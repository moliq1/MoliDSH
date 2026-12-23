import { Registry } from './registry.ts'
import { Fiber } from './fiber.ts'
import type { Cleanup, Plugin } from './types.ts'
export class Context {
  declare readonly root: Context
  declare readonly registry: Registry
  declare readonly fiber: Fiber
  constructor() {
    const self = new Proxy(this, {
      get(target, prop, receiver) {
        if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver)
        // A virtual property for learning receiver; real Cordis resolves services here.
        if (prop === 'pluginName') return (receiver as Context).fiber.name
        return Reflect.get(target, prop, receiver)
      }
    })
    Object.defineProperties(this, {
      root: { value: self },
      registry: { value: new Registry() },
      fiber: { value: new Fiber(self, null, 0) },
    })
    return self
  }
  extend<M extends object = Record<never, never>>(meta: M = {} as M): this & M {
    const child = Object.create(this) as this & M
    for (const key of Reflect.ownKeys(meta)) {
      Object.defineProperty(child, key, Reflect.getOwnPropertyDescriptor(meta, key)!)
    }
    return child
  }
  plugin(plugin: Plugin<undefined>): Fiber
  plugin<C>(plugin: Plugin<C>, config: C): Fiber
  plugin<C>(plugin: Plugin<C>, config?: C): Fiber {
    return this.registry.mount(this, plugin, config as C)
  }
  effect(setup: () => Cleanup | void): () => Promise<void> {
    return this.fiber.effect(setup)
  }
  dispose(): Promise<void> { return this.fiber.dispose() }
}
// Module augmentation declares a virtual property; Proxy implements it at runtime.
declare module './context.ts' {
  interface Context { readonly pluginName: string }
}
