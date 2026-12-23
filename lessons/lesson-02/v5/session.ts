import type { Message, SessionEvent } from './types.ts'

export class Session {
  readonly log: (SessionEvent & { ts: number })[] = []
  append(event: SessionEvent) {
    this.log.push({ ...event, ts: Date.now() })
  }
  deriveMessages(): Message[] {
    return this.log.map((e): Message => {
      if (e.type === 'user') return { role: 'user', content: e.text }
      if (e.type === 'assistant') return { role: 'assistant', content: e.text, toolCalls: e.toolCalls }
      return { role: 'tool', content: e.content, toolCallId: e.toolCallId }
    })
  }
}
