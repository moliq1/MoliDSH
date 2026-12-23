import type { Context } from './context.ts'
import { Fiber } from './fiber.ts'
import { init, resolveInject, type Plugin, type PluginInstance, type SetupResult } from './types.ts'
export type Runtime = { name: string; callback: Function; fibers: Set<Fiber> }
export class Registry {
  private entries = new Map<Function, Runtime>()
  private counter = 0
  resolve<C>(plugin: Plugin<C>): Function {
    if (typeof plugin === 'function') return plugin
    if (plugin && typeof plugin === 'object' && typeof plugin.apply === 'function') return plugin.apply
    throw new TypeError('invalid plugin')
  }
  get<C>(plugin: Plugin<C>): Runtime | undefined { return this.entries.get(this.resolve(plugin)) }
  values(): Runtime[] { return [...this.entries.values()] }
  mount<C>(ctx: Context, plugin: Plugin<C>, config: C): Fiber {
    ctx.fiber.assertOpen()
    const callback = this.resolve(plugin)
    let runtime = this.entries.get(callback)
    if (!runtime) {
      runtime = { name: plugin.name || callback.name || 'anonymous', callback, fibers: new Set() }
      this.entries.set(callback, runtime)
    }
    const fiber = new Fiber(ctx, runtime, ++this.counter, resolveInject(plugin.inject), config)
    runtime.fibers.add(fiber)
    ctx.fiber.children.add(fiber)
    fiber.setup = async (config) => {
      if (plugin.Config) {
        const result = plugin.Config['~standard'].validate(config)
        if ('then' in result) throw new TypeError('async config validation is not supported')
        if (result.issues) throw new TypeError('invalid config: ' + result.issues.map(i => i.message).join('; '))
        config = result.value
      }
      // Native ES classes only; normal functions must be called, not constructed.
      if (/^class\s/.test(Function.prototype.toString.call(callback))) {
        const instance = Reflect.construct(callback, [fiber.ctx, config]) as PluginInstance
        return instance[init]?.()
      }
      return Reflect.apply(callback, undefined, [fiber.ctx, config]) as SetupResult | Promise<SetupResult>
    }
    ctx.events.report('internal/plugin', fiber, 'mount')
    ctx.reflect.schedule()
    return fiber
  }
  detach(fiber: Fiber) {
    const runtime = fiber.runtime
    if (!runtime) return
    runtime.fibers.delete(fiber)
    fiber.ctx.events.report('internal/plugin', fiber, 'detach')
    fiber.parent!.fiber.children.delete(fiber)
    if (!runtime.fibers.size && this.entries.get(runtime.callback) === runtime) this.entries.delete(runtime.callback)
  }
  async delete<C>(plugin: Plugin<C>): Promise<void> {
    const runtime = this.get(plugin)
    if (!runtime) return
    const results = await Promise.allSettled([...runtime.fibers].map(f => f.dispose()))
    const errors = results.flatMap(r => r.status === 'rejected' ? [r.reason] : [])
    if (errors.length) throw new AggregateError(errors, 'plugin disposal failed')
  }
}
