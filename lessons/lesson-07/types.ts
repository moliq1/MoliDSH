import type { Context } from './context.ts'
export type Cleanup = () => void | Promise<void>
export type SetupResult = void | Cleanup
export const init = Symbol('plugin.init')
export type PluginInstance = { [init]?: () => SetupResult | Promise<SetupResult> }
export type FunctionPlugin<C> = (ctx: Context, config: C) => SetupResult | Promise<SetupResult>
// `object` permits ordinary classes that don't implement the optional init hook.
export type ClassPlugin<C> = new (ctx: Context, config: C) => object
export type ObjectPlugin<C> = { name?: string; apply: FunctionPlugin<C>; call?: never }
export type Plugin<C = undefined> = FunctionPlugin<C> | ClassPlugin<C> | ObjectPlugin<C>
export type State = 'pending' | 'loading' | 'active' | 'failed' | 'disposing' | 'disposed'
