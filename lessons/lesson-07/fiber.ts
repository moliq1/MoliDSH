import type { Context } from './context.ts'
import type { Runtime } from './registry.ts'
import type { Cleanup, SetupResult, State } from './types.ts'
export class Fiber {
  readonly ctx: Context
  readonly parent: Context | null
  readonly children = new Set<Fiber>()
  private cleanups: (() => Promise<void>)[] = []
  private closing = false
  private disposal?: Promise<void>
  private _state: State
  private _ready: Promise<void> = Promise.resolve()
  readonly runtime: Runtime | null
  readonly uid: number
  constructor(ctx: Context, runtime: Runtime | null, uid: number) {
    this.runtime = runtime
    this.uid = uid
    this.parent = runtime ? ctx : null
    this.ctx = runtime ? ctx.extend({ fiber: this }) : ctx
    this._state = runtime ? 'pending' : 'active'
  }
  get name() { return this.runtime?.name ?? 'root' }
  get state() { return this._state }
  get ready() { return this._ready }
  assertOpen() {
    if (this.closing || !['loading', 'active'].includes(this.state)) throw new Error('inactive context')
  }
  start(setup: () => Promise<SetupResult>) {
    if (!this.runtime || this.state !== 'pending') throw new Error('invalid start')
    this._state = 'loading'
    this._ready = Promise.resolve().then(async () => {
      if (this.closing) throw new Error('plugin disposed before loading')
      try {
        const cleanup = await setup()
        if (typeof cleanup === 'function') this.track(cleanup)
        else if (cleanup !== undefined) throw new TypeError('invalid plugin return value')
        this._state = 'active'
      } catch (error) {
        this.closing = true
        this._state = 'failed'
        try { await this.release() }
        catch (cleanupError) { throw new AggregateError([error, cleanupError], 'setup and cleanup failed') }
        throw error
      }
    })
    // Failure belongs to this fiber. Explicit await of ready still rejects.
    void this._ready.catch(() => {})
  }
  private track(cleanup: Cleanup): () => Promise<void> {
    let task: Promise<void> | undefined
    const off = () => task ??= Promise.resolve().then(cleanup)
    this.cleanups.push(off)
    return off
  }
  effect(setup: () => Cleanup | void): () => Promise<void> {
    this.assertOpen()
    const cleanup = setup()
    if (cleanup === undefined) return async () => {}
    if (typeof cleanup !== 'function') throw new TypeError('invalid effect')
    return this.track(cleanup)
  }
  private async release() {
    const errors: unknown[] = []
    // Educational policy: children first, then local cleanup in reverse order.
    for (const child of [...this.children].reverse()) {
      try { await child.dispose() } catch (e) { errors.push(e) }
    }
    for (const cleanup of this.cleanups.splice(0).reverse()) {
      try { await cleanup() } catch (e) { errors.push(e) }
    }
    if (errors.length) throw new AggregateError(errors, 'cleanup failed')
  }
  dispose(): Promise<void> {
    if (this.disposal) return this.disposal
    this.closing = true
    this.disposal = Promise.resolve().then(async () => {
      try { await this.ready } catch { /* setup error already exposed via ready */ }
      this._state = 'disposing'
      try { await this.release() }
      finally {
        this._state = 'disposed'
        this.ctx.registry.detach(this)
      }
    })
    return this.disposal
  }
}
