import type { Message, ToolCall } from './types.ts'
import type { Session } from './session.ts'
import type { LlmRuntime } from './llm.ts'
import type { ToolRuntime } from './tools.ts'

type Dependencies = { llm: LlmRuntime; tools: ToolRuntime; systemPrompt: () => string }
export class AgentLoop {
  private deps: Dependencies
  private maxSteps: number
  constructor(deps: Dependencies, maxSteps = 8) {
    this.deps = deps
    this.maxSteps = maxSteps
  }
  async run(session: Session, input: string, onDelta: (text: string) => void = () => {}): Promise<string> {
    const { llm, tools, systemPrompt } = this.deps
    session.append({ type: 'user', text: input })
    for (let step = 1; step <= this.maxSteps; step++) {
      const messages: Message[] = [{ role: 'system', content: systemPrompt() }, ...session.deriveMessages()]
      const calls: ToolCall[] = []
      let text = ''
      for await (const chunk of llm.stream({ messages, tools: tools.list() })) {
        if (chunk.type === 'text') {
          text += chunk.text
          onDelta(chunk.text)
        } else {
          calls.push(chunk.call)
        }
      }
      session.append({ type: 'assistant', text, toolCalls: calls.length ? calls : undefined })
      if (!calls.length) return text
      for (const call of calls) {
        const content = await tools.execute(call)
        session.append({ type: 'tool-result', toolCallId: call.id, name: call.name, content })
      }
    }
    return '达到最大执行步数'
  }
}
