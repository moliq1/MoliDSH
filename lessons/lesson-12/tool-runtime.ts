import { Service, type Context } from './index.ts'
export type ToolExecution = { name: string; args: unknown; sessionId?: string }
export type ToolResult = { content: string; isError?: boolean }
export type Decision = { allow: boolean; reason?: string }
export type Tool = { name: string; execute(args: unknown): string | Promise<string> }
type MaybePromise<T> = T | Promise<T>
declare module './events.ts' {
  interface Events {
    'tools/change'(): void
    'tools/result'(exec: ToolExecution, result: ToolResult): void
    'agent/text-delta'(sessionId: string, text: string): void
    'resolve'(input: string): MaybePromise<string | number | boolean | null | undefined>
    'job'(name: string): MaybePromise<void>
    'greet'(this: { name: string } | null, who: string): void
  }
  interface MiddlewareEvents {
    'tools/pre-execute'(exec: ToolExecution, next: () => MaybePromise<Decision>): MaybePromise<Decision>
    'tools/execute'(exec: ToolExecution, next: () => MaybePromise<ToolResult>): MaybePromise<ToolResult>
    'tools/post-execute'(exec: ToolExecution, result: ToolResult, next: () => MaybePromise<ToolResult>): MaybePromise<ToolResult>
    'format'(input: string, next: () => string): string
  }
}
declare module './context.ts' { interface Services { toolRuntime: EventToolRuntime } }
export class EventToolRuntime extends Service {
  private tools = new Map<string, Tool>()
  constructor(ctx: Context) { super(ctx, 'toolRuntime') }
  register(tool: Tool): () => void {
    if (this.tools.has(tool.name)) throw new Error('duplicate tool')
    this.tools.set(tool.name, tool)
    this.ctx.emit('tools/change')
    return () => { if (this.tools.get(tool.name) === tool) { this.tools.delete(tool.name); this.ctx.emit('tools/change') } }
  }
  list() { return [...this.tools.keys()] }
  async execute(exec: ToolExecution): Promise<ToolResult> {
    const decision = await this.ctx.waterfall('tools/pre-execute', exec, () => ({ allow: true }))
    let result: ToolResult
    if (!decision.allow) result = { content: `DENIED: ${decision.reason ?? exec.name}`, isError: true }
    else result = await this.ctx.waterfall('tools/execute', exec, async () => {
      const tool = this.tools.get(exec.name)
      if (!tool) return { content: 'Unknown tool: ' + exec.name, isError: true }
      try { return { content: await tool.execute(exec.args) } }
      catch (e) { return { content: `Tool error: ${e instanceof Error ? e.message : String(e)}`, isError: true } }
    })
    result = await this.ctx.waterfall('tools/post-execute', exec, result, () => result)
    this.ctx.emit('tools/result', exec, result)
    return result
  }
}
