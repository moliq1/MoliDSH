import type { Context } from './context.ts'
import type { Runtime } from './registry.ts'
import type { Impl } from './reflect.ts'
import type { Cleanup, SetupResult, State } from './types.ts'
export const FiberState = { PENDING: 'pending', LOADING: 'loading', ACTIVE: 'active', FAILED: 'failed', UNLOADING: 'unloading', DISPOSED: 'disposed' } as const
export const INACTIVE = '__INACTIVE__'
export class Fiber {
  readonly ctx: Context
  readonly parent: Context | null
  readonly children = new Set<Fiber>()
  readonly snapshot = new Map<string, Impl>()
  readonly provided = new Map<string, Impl>()
  readonly dependencies: readonly string[]
  readonly runtime: Runtime | null
  readonly uid: number
  state: State
  error: unknown
  closing = false
  config: unknown
  configRevision = 0
  activation = 0
  appliedEpoch = INACTIVE
  failedEpoch = INACTIVE
  inertia?: Promise<void>
  private dirty = false
  setup?: (config: unknown) => Promise<SetupResult>
  private cleanups: (() => Promise<void>)[] = []
  constructor(ctx: Context, runtime: Runtime | null, uid: number, deps: readonly string[], config?: unknown) {
    this.runtime = runtime; this.uid = uid; this.dependencies = deps; this.config = config
    this.parent = runtime ? ctx : null
    this.ctx = runtime ? ctx.extend({ fiber: this }) : ctx
    this.state = runtime ? 'pending' : 'active'
  }
  transition(state: State) {
    const old = this.state
    if (old === state) return
    this.state = state
    this.ctx.events.report('internal/status', this, old)
    this.ctx.reflect.schedule()
  }
  get name() { return this.runtime?.name ?? 'root' }
  get epoch() { return this.ctx.reflect.epoch(this) }
  // Local queue only. A pending fiber with missing dependencies is settled, not active.
  get ready(): Promise<void> { return this.settle().then(() => { if (this.state === 'failed') throw this.error }) }
  async settle(): Promise<void> { while (this.inertia) await this.inertia }
  kick(): void {
    if (this.state === 'disposed') return
    this.dirty = true
    if (this.inertia) return
    this.inertia = Promise.resolve().then(async () => {
      while (this.dirty) {
        this.dirty = false
        await this.ctx.reflect.reconcile(this)
      }
    }).finally(() => {
      this.inertia = undefined
      if (this.dirty) this.kick()
    })
  }
  assertOpen() { if (this.closing || !['loading', 'active'].includes(this.state)) throw new Error('inactive context') }
  track(cleanup: Cleanup): () => Promise<void> {
    let task: Promise<void> | undefined
    const off = () => task ??= Promise.resolve().then(cleanup)
    this.cleanups.push(off); return off
  }
  effect(setup: () => Cleanup | void) {
    this.assertOpen(); const off = setup()
    if (off === undefined) return async () => {}
    if (typeof off !== 'function') throw new TypeError('invalid effect')
    return this.track(off)
  }
  async release(): Promise<void> {
    const errors: unknown[] = []
    for (const cleanup of this.cleanups.splice(0).reverse()) {
      try { await cleanup() } catch (e) { errors.push(e) }
    }
    if (errors.length) throw new AggregateError(errors, 'cleanup failed')
  }
  dispose(): Promise<void> { this.closing = true; this.ctx.reflect.schedule(); return this.settle() }
  update(config: unknown): Promise<void> {
    if (!this.runtime || this.closing || this.state === 'disposed') throw new Error('cannot update inactive fiber')
    this.config = config; return this.restart()
  }
  restart(): Promise<void> {
    if (!this.runtime || this.closing || this.state === 'disposed') throw new Error('cannot restart inactive fiber')
    this.configRevision++; this.ctx.reflect.schedule(); return this.ready
  }
}
