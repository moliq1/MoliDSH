import type { Context } from './context.ts'
import { init } from './types.ts'
export abstract class Service {
  static readonly init: typeof init = init
  readonly ctx: Context
  readonly name: string
  constructor(ctx: Context, name?: string) {
    this.ctx = ctx
    this.name = name ?? (this.constructor as { provide?: string }).provide ?? ''
    ctx.provide(this.name, this)
  }
}
