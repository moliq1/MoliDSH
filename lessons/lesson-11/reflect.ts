import { isCancellation } from './resources.ts'
import type { Context } from './context.ts'
import { INACTIVE, type Fiber } from './fiber.ts'
export type Impl = { name: string; value: unknown; fiber: Fiber; revision: number; retiring: boolean }
// Each fiber owns a queue. The container only resolves dependencies and wakes queues.
export class ServiceContainer {
  private store = new Map<string, Impl>()
  private revision = 0
  readonly root: Context
  readonly errors: unknown[] = []
  constructor(root: Context) { this.root = root }
  getImpl(name: string): Impl | undefined {
    const impl = this.store.get(name)
    return impl && !impl.retiring && !impl.fiber.closing && impl.fiber.state === 'active' ? impl : undefined
  }
  get(name: string): unknown { return this.getImpl(name)?.value }
  lookup(fiber: Fiber, name: string): unknown {
    if (!fiber.runtime) return this.get(name)
    const impl = fiber.snapshot.get(name)
    if (impl) return impl.value
    if (fiber.dependencies.includes(name)) throw new Error(`inactive dependency: ${name}`)
    throw new Error(`service ${name} requires inject`)
  }
  provide(fiber: Fiber, name: string, value: unknown): () => void {
    fiber.assertOpen()
    if (!name || name in this.root || name === 'then' || name === 'pluginName' || name.startsWith('_')) throw new Error(`reserved service: ${name}`)
    if (this.store.has(name)) throw new Error(`duplicate service: ${name}`)
    if (fiber.dependencies.includes(name)) throw new Error(`cannot provide own dependency: ${name}`)
    const impl: Impl = { name, value, fiber, revision: ++this.revision, retiring: false }
    this.store.set(name, impl); fiber.provided.set(name, impl); fiber.snapshot.set(name, impl)
    if (fiber.state === 'active') this.root.events.report('internal/service', name, value)
    this.schedule()
    return () => { if (this.store.get(name) === impl) { impl.retiring = true; this.schedule() } }
  }
  private fibers(): Fiber[] { return this.root.registry.values().flatMap(r => [...r.fibers]) }
  private all(): Fiber[] { return [this.root.fiber, ...this.fibers()] }
  missing(fiber: Fiber): string[] { return fiber.dependencies.filter(n => !this.getImpl(n)) }
  epoch(f: Fiber): string {
    if (f.closing || f.state === 'disposed') return INACTIVE
    if (!f.runtime) return ''
    const parent = f.parent!.fiber
    if (parent.closing || !['loading', 'active'].includes(parent.state)) return INACTIVE
    const impls = f.dependencies.map(n => this.getImpl(n))
    if (impls.some(i => !i)) return INACTIVE
    return `${f.configRevision}|${impls.map(i => `${i!.fiber.uid}:${i!.revision}`).join(',')}`
  }
  // Capture actual consumers of a retiring implementation, including LOADING consumers.
  private async drain(impls: Impl[]) {
    const affected = this.fibers().filter(f => impls.some(i => f !== i.fiber && f.dependencies.includes(i.name) && f.snapshot.get(i.name) === i))
    for (const f of affected) f.kick()
    await Promise.all(affected.map(f => f.settle()))
  }
  private remove(impl: Impl) {
    if (this.store.get(impl.name) === impl) { this.store.delete(impl.name); this.root.events.report('internal/service', impl.name, undefined) }
    if (impl.fiber.provided.get(impl.name) === impl) impl.fiber.provided.delete(impl.name)
    if (impl.fiber.snapshot.get(impl.name) === impl) impl.fiber.snapshot.delete(impl.name)
  }
  private async withdraw(impl: Impl) {
    impl.retiring = true; this.schedule()
    await this.drain([impl]); this.remove(impl); this.schedule()
  }
  private async stop(f: Fiber, failure = false, failureEpoch = f.appliedEpoch) {
    f.transition('unloading')
    f.scope.abort()
    const provided = [...f.provided.values()]
    for (const impl of provided) impl.retiring = true
    const children = [...f.children].reverse()
    for (const child of children) child.closing = true
    this.schedule()
    // Keep all old snapshots until dependents and children have finished cleanup.
    await Promise.all(children.map(child => child.settle()))
    await this.drain(provided)
    try { await f.release() } catch (e) { this.errors.push(e); f.error = failure ? new AggregateError([f.error, e], 'setup and cleanup failed') : e; failure = true }
    for (const impl of provided) this.remove(impl)
    f.snapshot.clear(); f.appliedEpoch = INACTIVE
    if (f.closing) { f.transition('disposed'); this.root.registry.detach(f) }
    else if (failure) { f.failedEpoch = failureEpoch; f.transition('failed') }
    else f.transition('pending')
  }
  private async start(f: Fiber, epoch: string) {
    f.snapshot.clear()
    for (const name of f.dependencies) f.snapshot.set(name, this.getImpl(name)!)
    const config = f.config
    f.appliedEpoch = epoch; f.activation++; f.error = undefined; f.beginScope()
    f.transition('loading')
    try {
      // Yield once so an invalidation before setup can skip stale work.
      await Promise.resolve()
      if (f.epoch !== epoch) { await this.stop(f); return }
      const cleanup = await f.setup!(config)
      if (typeof cleanup === 'function') f.track(cleanup)
      else if (cleanup !== undefined) throw new TypeError('invalid plugin return value')
      await f.scope.waitReady()
    } catch (e) {
      if (f.epoch !== epoch && isCancellation(e, f.signal)) { await this.stop(f); return }
      f.error = e; this.errors.push(e); await this.stop(f, true, epoch); return
    }
    if (f.epoch !== epoch) { await this.stop(f); return }
    f.transition('active')
    for (const impl of f.provided.values()) if (!impl.retiring) this.root.events.report('internal/service', impl.name, impl.value)
  }
  async reconcile(f: Fiber) {
    // Only called from this fiber's own inertia task.
    if (f.state === 'disposed') return
    if (f.closing) { await this.stop(f); return }
    if (f.runtime && f.state === 'active' && f.epoch !== f.appliedEpoch) { await this.stop(f); return }
    const retiring = [...f.provided.values()].find(i => i.retiring)
    if (retiring) { await this.withdraw(retiring); return }
    if (!f.runtime) return
    const desired = f.epoch
    if (desired === INACTIVE) return
    if (f.state === 'failed' && desired === f.failedEpoch) return
    if (f.state === 'pending' || f.state === 'failed') await this.start(f, desired)
  }
  // Broad wakeup for teaching; can replace with reverse dependency index.
  schedule(): void { for (const f of this.all()) f.kick() }
  async flush(): Promise<void> {
    this.schedule()
    while (true) {
      const tasks = this.all().flatMap(f => f.inertia ? [f.inertia] : [])
      if (!tasks.length) return
      await Promise.all(tasks)
    }
  }
}
