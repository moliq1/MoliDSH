import type { Context } from './context.ts'
export type Cleanup = () => void | Promise<void>
export type SetupResult = void | Cleanup
export const init = Symbol('plugin.init')
export type PluginInstance = { [init]?: () => SetupResult | Promise<SetupResult> }
export type Inject = readonly string[] | Readonly<Record<string, unknown>>
export type StandardSchema<C = unknown> = { '~standard': { validate(value: unknown): { value: C; issues?: undefined } | { issues: readonly { message: string }[] } } }
type Meta = { name?: string; inject?: Inject; Config?: StandardSchema }
export type FunctionPlugin<C> = ((ctx: Context, config: C) => SetupResult | Promise<SetupResult>) & Meta
export type ClassPlugin<C> = (new (ctx: Context, config: C) => object) & Meta
export type ObjectPlugin<C> = Meta & { apply: FunctionPlugin<C>; call?: never }
export type Plugin<C = undefined> = FunctionPlugin<C> | ClassPlugin<C> | ObjectPlugin<C>
export type State = 'pending' | 'loading' | 'active' | 'failed' | 'unloading' | 'disposed'
export function resolveInject(input?: Inject): string[] { return [...new Set(Array.isArray(input) ? input : Object.keys(input ?? {}))] }
