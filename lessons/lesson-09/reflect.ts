import type { Context } from './context.ts'
import type { Fiber } from './fiber.ts'
export type Impl = { name: string; value: unknown; fiber: Fiber; revision: number; retiring: boolean }
// One serialized reconciliation queue. Setup/cleanup must not await this queue.
export class ServiceContainer {
  private store = new Map<string, Impl>()
  private revision = 0
  private task?: Promise<void>
  private dirty = false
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
  missing(fiber: Fiber): string[] { return fiber.dependencies.filter(n => !this.getImpl(n)) }
  private invalid(fiber: Fiber): boolean { return fiber.dependencies.some(n => this.getImpl(n) !== fiber.snapshot.get(n)) }
  private async withdraw(impl: Impl) {
    impl.retiring = true
    // Dependents keep their old snapshots until their cleanup completes.
    for (const f of this.fibers()) {
      if (f.state === 'active' && f.dependencies.some(n => f.snapshot.get(n) === impl)) await this.stop(f, f.closing)
    }
    if (this.store.get(impl.name) === impl) { this.store.delete(impl.name); this.root.events.report('internal/service', impl.name, undefined) }
    if (impl.fiber.provided.get(impl.name) === impl) impl.fiber.provided.delete(impl.name)
    if (impl.fiber.snapshot.get(impl.name) === impl) impl.fiber.snapshot.delete(impl.name)
  }
  private async stop(f: Fiber, permanent: boolean, failure = false) {
    if (f.state === 'disposed' || f.state === 'unloading') return
    f.transition('unloading')
    // First make all of this provider's services unavailable to NEW consumers.
    for (const impl of f.provided.values()) impl.retiring = true
    // Ownership: old activation's children are discarded even when parent will restart.
    for (const child of [...f.children].reverse()) { child.closing = true; await this.stop(child, true) }
    // Dependencies: stop other consumers before closing the actual resources.
    // Keep the provider's own snapshot during its cleanup.
    const provided = [...f.provided.values()]
    for (const impl of provided) {
      for (const consumer of this.fibers()) {
        if (consumer.state === 'active' && consumer.dependencies.some(n => consumer.snapshot.get(n) === impl)) await this.stop(consumer, consumer.closing)
      }
    }
    try { await f.release() } catch (e) { this.errors.push(e); f.error = e; failure = true }
    for (const impl of provided) await this.withdraw(impl)
    f.snapshot.clear()
    if (permanent || f.closing) { f.transition('disposed'); this.root.registry.detach(f) }
    else f.transition(failure ? 'failed' : 'pending')
  }
  private async start(f: Fiber) {
    f.snapshot.clear()
    for (const name of f.dependencies) f.snapshot.set(name, this.getImpl(name)!)
    f.transition('loading')
    try {
      const cleanup = await f.setup!()
      if (typeof cleanup === 'function') f.track(cleanup)
      else if (cleanup !== undefined) throw new TypeError('invalid plugin return value')
      if (f.closing || this.invalid(f) || f.parent?.fiber.closing) await this.stop(f, f.closing || !!f.parent?.fiber.closing)
      else { f.transition('active'); for (const impl of f.provided.values()) if (!impl.retiring) this.root.events.report('internal/service', impl.name, impl.value) }
    } catch (e) { f.error = e; this.errors.push(e); await this.stop(f, f.closing, true) }
  }
  private async reconcile() {
    while (true) {
      if (this.root.fiber.closing && this.root.fiber.state !== 'disposed') { await this.stop(this.root.fiber, true); continue }
      const all = this.fibers()
      const closing = all.find(f => f.closing && f.state !== 'disposed')
      if (closing) { await this.stop(closing, true); continue }
      const retiring = [...this.store.values()].find(i => i.retiring)
      if (retiring) { await this.withdraw(retiring); continue }
      const invalid = all.find(f => f.state === 'active' && this.invalid(f))
      if (invalid) { await this.stop(invalid, false); continue }
      const next = all.find(f => f.state === 'pending' && f.parent?.fiber.state === 'active' && !this.missing(f).length)
      if (next) { await this.start(next); continue }
      break
    }
  }
  schedule(): void {
    this.dirty = true
    if (!this.task) {
      this.task = Promise.resolve().then(async () => {
        while (this.dirty) { this.dirty = false; await this.reconcile() }
      }).finally(() => { this.task = undefined; if (this.dirty) this.schedule() })
    }
  }
  async flush(): Promise<void> { this.schedule(); while (this.task) await this.task }
}
