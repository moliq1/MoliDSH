import type { Context } from './context.ts'
import type { Runtime } from './registry.ts'
import type { Impl } from './reflect.ts'
import type { Cleanup, SetupResult, State } from './types.ts'
import { ResourceScope, type EffectSetup } from './resources.ts'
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
  scope: ResourceScope
  private createScope() { return new ResourceScope(issue => { if (issue.phase === 'task' || (issue.phase === 'acquire' && this.state === 'active')) this.ctx.reflect.errors.push(issue.error) }) }
  beginScope() { this.scope = this.createScope() }
  get signal() { return this.scope.signal }
  constructor(ctx: Context, runtime: Runtime | null, uid: number, deps: readonly string[], config?: unknown) {
    this.runtime = runtime; this.uid = uid; this.dependencies = deps; this.config = config
    this.parent = runtime ? ctx : null
    this.ctx = runtime ? ctx.extend({ fiber: this }) : ctx
    this.state = runtime ? 'pending' : 'active'
    this.scope = this.createScope()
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
    if (this.closing || (this.runtime && ['loading', 'active'].includes(this.state) && this.epoch !== this.appliedEpoch)) this.scope.abort()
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
  assertOpen() { if (this.closing || this.signal.aborted || !['loading', 'active'].includes(this.state)) throw new Error('inactive context') }
  track(cleanup: Cleanup) { return this.scope.track(cleanup) }
  effect(setup: EffectSetup, label?: string) { this.assertOpen(); return this.scope.effect(setup, label) }
  spawn(work: (signal: AbortSignal) => void | PromiseLike<void>, label?: string) { this.assertOpen(); return this.scope.spawn(work, label) }
  release(): Promise<void> { return this.scope.release() }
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
