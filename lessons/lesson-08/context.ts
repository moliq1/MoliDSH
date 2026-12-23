import { Registry } from './registry.ts'
import { Fiber } from './fiber.ts'
import { ServiceContainer } from './reflect.ts'
import type { Cleanup, Inject, Plugin, FunctionPlugin } from './types.ts'
// Extend this interface from service modules.
export interface Services {}
export class Context {
  declare readonly root: Context
  declare readonly registry: Registry
  declare readonly fiber: Fiber
  declare readonly reflect: ServiceContainer
  constructor() {
    const self = new Proxy(this, {
      get(target, prop, receiver) {
        if (Reflect.has(target, prop) || typeof prop !== 'string' || prop === 'then' || prop.startsWith('_')) return Reflect.get(target, prop, receiver)
        const ctx = receiver as Context
        if (prop === 'pluginName') return ctx.fiber.name
        return target.reflect.lookup(ctx.fiber, prop)
      },
    })
    Object.defineProperties(this, {
      root: { value: self }, registry: { value: new Registry() },
      reflect: { value: new ServiceContainer(self) }, fiber: { value: new Fiber(self, null, 0, []) },
    })
    return self
  }
  extend<M extends object = Record<never, never>>(meta: M = {} as M): this & M {
    const child = Object.create(this) as this & M
    for (const key of Reflect.ownKeys(meta)) Object.defineProperty(child, key, Reflect.getOwnPropertyDescriptor(meta, key)!)
    return child
  }
  plugin(plugin: Plugin<undefined>): Fiber
  plugin<C>(plugin: Plugin<C>, config: C): Fiber
  plugin<C>(plugin: Plugin<C>, config?: C): Fiber { return this.registry.mount(this, plugin, config as C) }
  inject(deps: Inject, callback: FunctionPlugin<undefined>): Fiber { return this.plugin({ inject: deps, apply: callback }) }
  provide<K extends string>(name: K, value: NoInfer<K> extends keyof Services ? Services[NoInfer<K>] : unknown): () => void {
    return this.reflect.provide(this.fiber, name, value)
  }
  get<K extends keyof Services & string>(name: K): Services[K] | undefined
  get(name: string): unknown
  get(name: string): unknown { return this.reflect.get(name) }
  effect(setup: () => Cleanup | void) { return this.fiber.effect(setup) }
  flush() { return this.reflect.flush() }
  dispose() { return this.fiber.dispose() }
}
export interface Context extends Services { readonly pluginName: string }
