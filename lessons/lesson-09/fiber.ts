import type { Context } from './context.ts'
import type { Runtime } from './registry.ts'
import type { Impl } from './reflect.ts'
import type { Cleanup, SetupResult, State } from './types.ts'
export class Fiber {
  readonly ctx: Context
  readonly parent: Context | null
  readonly children = new Set<Fiber>()
  // Snapshot of explicit injected dependencies and own provided services.
  readonly snapshot = new Map<string, Impl>()
  readonly provided = new Map<string, Impl>()
  readonly dependencies: readonly string[]
  readonly runtime: Runtime | null
  readonly uid: number
  state: State
  error: unknown
  closing = false
  setup?: () => Promise<SetupResult>
  private cleanups: (() => Promise<void>)[] = []
  constructor(ctx: Context, runtime: Runtime | null, uid: number, deps: readonly string[]) {
    this.runtime = runtime; this.uid = uid; this.dependencies = deps
    this.parent = runtime ? ctx : null
    this.ctx = runtime ? ctx.extend({ fiber: this }) : ctx
    this.state = runtime ? 'pending' : 'active'
  }
  transition(state: State) {
    const old = this.state
    if (old === state) return
    this.state = state
    this.ctx.events.report('internal/status', this, old)
  }
  get name() { return this.runtime?.name ?? 'root' }
  // Settled does not mean ACTIVE: missing dependencies leave it pending.
  get ready(): Promise<void> { return this.ctx.flush().then(() => { if (this.state === 'failed') throw this.error }) }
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
  dispose(): Promise<void> { this.closing = true; return this.ctx.flush() }
}
