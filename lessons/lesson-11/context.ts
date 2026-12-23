import { EventBus, type EventName, type MiddlewareName, type Listener, type EventOptions, type CallArgs, type WaterfallTail, type MiddlewareResult, type ThisArg } from './events.ts'
import { Registry } from './registry.ts'
import { Fiber } from './fiber.ts'
import { ServiceContainer } from './reflect.ts'
import type { Inject, Plugin, FunctionPlugin } from './types.ts'
import type { EffectSetup } from './resources.ts'
// Extend this interface from service modules.
export interface Services {}
export class Context {
  declare readonly root: Context
  declare readonly registry: Registry
  declare readonly fiber: Fiber
  declare readonly reflect: ServiceContainer
  declare readonly events: EventBus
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
      root: { value: self }, events: { value: new EventBus() }, registry: { value: new Registry() },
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
  get signal(): AbortSignal { return this.fiber.signal }
  effect(setup: EffectSetup, label?: string) { return this.fiber.effect(setup, label) }
  spawn(work: (signal: AbortSignal) => void | PromiseLike<void>, label?: string) { return this.fiber.spawn(work, label) }
  on<K extends EventName | MiddlewareName>(name: K, listener: Listener<NoInfer<K>>, options?: boolean | EventOptions) { return this.events.on<K>(this, name, listener, options) }
  emit<K extends EventName>(...args: CallArgs<K>) { return this.events.emit<K>(...args) }
  parallel<K extends EventName>(...args: CallArgs<K>) { return this.events.parallel<K>(...args) }
  serial<K extends EventName>(...args: CallArgs<K>) { return this.events.serial<K>(...args) }
  bail<K extends EventName>(...args: CallArgs<K>) { return this.events.bail<K>(...args) }
  waterfall<K extends MiddlewareName>(name: K, ...args: WaterfallTail<NoInfer<K>>): MiddlewareResult<K>
  waterfall<K extends MiddlewareName>(thisArg: ThisArg, name: K, ...args: WaterfallTail<NoInfer<K>>): MiddlewareResult<K>
  waterfall(...args: unknown[]): unknown { return Reflect.apply(this.events.waterfall, this.events, args) }
  flush() { return this.reflect.flush() }
  dispose() { return this.fiber.dispose() }
}
export interface Context extends Services { readonly pluginName: string }
