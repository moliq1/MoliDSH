import type { Context } from './context.ts'
import type { Fiber } from './fiber.ts'
import type { State } from './types.ts'

export type DispatchMode = 'emit' | 'parallel' | 'serial' | 'bail' | 'waterfall'
// Extend these interfaces with declare module. Middleware has its own signature map.
export interface Events {
  'internal/dispatch'(mode: DispatchMode, name: string, args: readonly unknown[], thisArg: unknown): void
  'internal/status'(fiber: Fiber, oldState: State): void
  'internal/plugin'(fiber: Fiber, action: 'mount' | 'detach'): void
  'internal/service'(name: string, value: unknown): void
}
export interface MiddlewareEvents {}
type Fn = (...args: any[]) => any // erased heterogeneous storage boundary
export type EventName = keyof Events & string
export type MiddlewareName = keyof MiddlewareEvents & string
export type Listener<K extends EventName | MiddlewareName> = K extends EventName ? Events[K] : K extends MiddlewareName ? MiddlewareEvents[K] : never
export type EventArgs<K extends EventName> = Events[K] extends Fn ? Parameters<Events[K]> : never
export type EventResult<K extends EventName> = Events[K] extends Fn ? ReturnType<Events[K]> : never
type TailArgs<T extends unknown[]> = T extends [...infer A, unknown] ? A : never
export type MiddlewareArgs<K extends MiddlewareName> = MiddlewareEvents[K] extends Fn ? TailArgs<Parameters<MiddlewareEvents[K]>> : never
export type MiddlewareResult<K extends MiddlewareName> = MiddlewareEvents[K] extends Fn ? ReturnType<MiddlewareEvents[K]> : never
export type ThisArg = object | null
export type CallArgs<K extends EventName> = { [P in K]: [name: P, ...args: EventArgs<P>] | [thisArg: ThisArg, name: P, ...args: EventArgs<P>] }[K]
export type WaterfallTail<K extends MiddlewareName> = [...args: MiddlewareArgs<K>, inner: (...args: MiddlewareArgs<K>) => MiddlewareResult<K>]

export type EventOptions = { prepend?: boolean }
type Hook = { ctx: Context; callback: Fn }
export const isBailed = (value: unknown) => value !== undefined && value !== null && value !== false
function isThenable(x: unknown): x is PromiseLike<unknown> { return (typeof x === 'object' && x !== null || typeof x === 'function') && typeof (x as PromiseLike<unknown>).then === 'function' }

export class EventBus {
  private hooks = new Map<string, Hook[]>()
  // Errors of detached emit promises and framework diagnostics, not ordinary synchronous emit errors.
  readonly detachedErrors: unknown[] = []
  on<K extends EventName | MiddlewareName>(ctx: Context, name: K, callback: Listener<NoInfer<K>>, options?: boolean | EventOptions): () => void {
    ctx.fiber.assertOpen()
    const hook: Hook = { ctx, callback: callback as Fn }
    const list = this.hooks.get(name) ?? []
    const prepend = typeof options === 'boolean' ? options : options?.prepend
    // Use registration identity, not callback identity: same callback may be registered twice.
    const off = () => {
      const i = list.indexOf(hook)
      if (i >= 0) list.splice(i, 1)
      if (!list.length && this.hooks.get(name) === list) this.hooks.delete(name)
    }
    const handle = ctx.effect(() => {
      this.hooks.set(name, list)
      if (prepend) list.unshift(hook); else list.push(hook)
      return off
    })
    return () => { void handle().catch(() => {}) }
  }
  count(name: string): number { return this.hooks.get(name)?.length ?? 0 }
  private dispatch(mode: DispatchMode, raw: unknown[]) {
    const thisArg = typeof raw[0] === 'string' ? null : raw.shift()
    const name = raw.shift()
    if (typeof name !== 'string') throw new TypeError('invalid event name')
    // Copy arguments for diagnostics; values remain references, not deep clones.
    if (!name.startsWith('internal/')) this.emit('internal/dispatch', mode, name, [...raw], thisArg)
    // Snapshot listener order: later registration/removal affects future dispatches.
    const callbacks = (this.hooks.get(name) ?? []).map(h => h.callback.bind(thisArg))
    return { callbacks, args: raw, thisArg }
  }
  emit<K extends EventName>(...raw: CallArgs<K>): void {
    const { callbacks, args } = this.dispatch('emit', raw)
    for (const cb of callbacks) {
      const result = cb(...args)
      if (isThenable(result)) void Promise.resolve(result).catch(e => { this.detachedErrors.push(e) })
    }
  }
  async parallel<K extends EventName>(...raw: CallArgs<K>): Promise<void> {
    const { callbacks, args } = this.dispatch('parallel', raw)
    const results = await Promise.allSettled(callbacks.map(async cb => cb(...args)))
    const errors = results.flatMap(r => r.status === 'rejected' ? [r.reason] : [])
    if (errors.length) throw new AggregateError(errors, 'parallel listeners failed')
  }
  async serial<K extends EventName>(...raw: CallArgs<K>): Promise<Awaited<EventResult<K>> | undefined> {
    const { callbacks, args } = this.dispatch('serial', raw)
    for (const cb of callbacks) {
      const result = await cb(...args)
      if (isBailed(result)) return result
    }
  }
  bail<K extends EventName>(...raw: CallArgs<K>): EventResult<K> | undefined {
    const { callbacks, args } = this.dispatch('bail', raw)
    for (const cb of callbacks) {
      const result = cb(...args)
      if (isThenable(result)) {
        void Promise.resolve(result).catch(e => { this.detachedErrors.push(e) })
        throw new TypeError('bail requires synchronous listeners; use serial')
      }
      if (isBailed(result)) return result
    }
  }
  waterfall<K extends MiddlewareName>(name: K, ...args: WaterfallTail<NoInfer<K>>): MiddlewareResult<K>
  waterfall<K extends MiddlewareName>(thisArg: ThisArg, name: K, ...args: WaterfallTail<NoInfer<K>>): MiddlewareResult<K>
  waterfall(...raw: unknown[]): unknown {
    const { callbacks, args, thisArg } = this.dispatch('waterfall', raw)
    const inner = args.pop()
    if (typeof inner !== 'function') throw new TypeError('missing waterfall default')
    // Each layer has its own single-use next. Unlike the upstream Cordis implementation's shared shift cursor,
    // accidental double invocation cannot repeat the underlying tool.
    const invoke = (i: number): unknown => {
      if (i === callbacks.length) return Reflect.apply(inner, thisArg, args)
      let called = false
      const next = () => {
        if (called) throw new Error('next() called more than once')
        called = true
        return invoke(i + 1)
      }
      return callbacks[i](...args, next)
    }
    return invoke(0)
  }
  // Internal framework observers must not break the lifecycle coordinator.
  report<K extends EventName>(...raw: CallArgs<K>): void {
    try { this.emit<K>(...raw) } catch (e) { this.detachedErrors.push(e) }
  }
}
