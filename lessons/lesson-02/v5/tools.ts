import type { ToolCall, ToolSchema } from './types.ts'
export type ToolDefinition = ToolSchema & { execute(args: unknown): string | Promise<string> }
export class ToolRuntime {
  private registry = new Map<string, ToolDefinition>()
  register(tool: ToolDefinition) {
    if (this.registry.has(tool.name)) throw new Error(`重复工具: ${tool.name}`)
    this.registry.set(tool.name, tool)
    return () => { this.registry.delete(tool.name) }
  }
  list(): ToolSchema[] {
    return [...this.registry.values()].map(({ name, description, parameters }) => ({ name, description, parameters }))
  }
  async execute(call: ToolCall): Promise<string> {
    try {
      const tool = this.registry.get(call.name)
      if (!tool) throw new Error(`未知工具: ${call.name}`)
      const args: unknown = JSON.parse(call.arguments)
      return await tool.execute(args)
    } catch (error) {
      return `工具错误: ${String(error)}`
    }
  }
}
export function installTime(tools: ToolRuntime, now = () => new Date().toLocaleString('zh-CN')) {
  return tools.register({
    name: 'get_time', description: '获取时间', parameters: { type: 'object', properties: {} },
    execute: () => now(),
  })
}
