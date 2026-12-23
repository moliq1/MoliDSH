import { Service, type Context } from './index.ts'
export interface Llm { generate(input: string): string }
export interface Tools { list(): string[] }
declare module './context.ts' { interface Services { llm: Llm; tools: Tools; agentLoop: AgentLoop; cache: string; db: { name: string }; clock: { now(): number } } }
export class AgentLoop extends Service {
  static inject = ['llm', 'tools']
  constructor(ctx: Context) { super(ctx, 'agentLoop') }
  run(input: string) { return `${this.ctx.llm.generate(input)}; tools=${this.ctx.tools.list().join(',')}` }
}
export const model = { name: 'model', apply(ctx: Context, config: { name: string }) { ctx.provide('llm', { generate: (input: string) => `${config.name}: ${input}` }) } }
export class ToolRuntime extends Service implements Tools {
  constructor(ctx: Context) { super(ctx, 'tools') }
  list() { return ['get_time'] }
}
