import type { LlmAdapter, Message, ToolCall, ToolSchema } from './types.ts'
export interface Tool extends ToolSchema { execute(args: unknown): string | Promise<string> }
export class Session {
  readonly messages: Message[] = []
}
export class AgentLoop {
  private adapter: LlmAdapter
  private tools: Map<string, Tool>
  private maxSteps: number
  constructor(adapter: LlmAdapter, tools: Tool[], maxSteps = 8) {
    this.adapter = adapter
    this.tools = new Map(tools.map(t => [t.name, t]))
    this.maxSteps = maxSteps
  }
  async run(session: Session, input: string, signal?: AbortSignal, onDelta: (s: string) => void = () => {}, onTool: (c: ToolCall) => void = () => {}): Promise<string> {
    signal?.throwIfAborted()
    session.messages.push({ role: 'user', content: input })
    for (let step = 0; step < this.maxSteps; step++) {
      signal?.throwIfAborted()
      let text = ''
      const calls: ToolCall[] = []
      const messages: Message[] = [{ role: 'system', content: '你是助手。用户要求查询真实时间或精确加法时，请调用工具，然后根据结果回答。' }, ...session.messages]
      const tools = [...this.tools.values()].map(({ name, description, parameters }) => ({ name, description, parameters }))
      for await (const chunk of this.adapter.stream({ messages, tools, signal })) {
        if (chunk.type === 'text') { text += chunk.text; onDelta(chunk.text) }
        else calls.push(chunk.call)
      }
      signal?.throwIfAborted()
      session.messages.push({ role: 'assistant', content: text, toolCalls: calls.length ? calls : undefined })
      if (!calls.length) return text
      for (const call of calls) {
        signal?.throwIfAborted()
        onTool(call)
        let content: string
        try {
          const tool = this.tools.get(call.name)
          if (!tool) throw new Error(`Unknown tool: ${call.name}`)
          const args: unknown = JSON.parse(call.arguments)
          content = await tool.execute(args)
        } catch (e) { content = `Tool error: ${String(e)}` }
        session.messages.push({ role: 'tool', toolCallId: call.id, content })
      }
    }
    throw new Error('Reached maxSteps')
  }
}
export function makeTools(clock = () => new Date().toISOString()): Tool[] {
  return [
    { name: 'get_time', description: '获取当前 UTC 时间（ISO 8601）', parameters: { type: 'object', properties: {}, additionalProperties: false }, execute: args => {
      if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length) throw new Error('Expected empty object')
      return clock()
    } },
    { name: 'add', description: '精确计算两个数字的和', parameters: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'], additionalProperties: false }, execute: args => {
      if (!args || typeof args !== 'object' || Array.isArray(args) || !('a' in args) || !('b' in args) || typeof args.a !== 'number' || typeof args.b !== 'number' || !Number.isFinite(args.a) || !Number.isFinite(args.b) || Object.keys(args).length !== 2) throw new Error('Expected finite numbers a and b')
      const sum = args.a + args.b
      if (!Number.isFinite(sum)) throw new Error('Overflow')
      return String(sum)
    } }
  ]
}
