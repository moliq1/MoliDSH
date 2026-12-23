import type { Chunk, GenerateOptions, LlmAdapter } from './types.ts'

export class LlmRuntime {
  constructor(privateAdapter: LlmAdapter) { this.adapter = privateAdapter }
  private adapter: LlmAdapter
  stream(options: GenerateOptions): AsyncIterable<Chunk> {
    return this.adapter.stream(options)
  }
}

export class MockAdapter implements LlmAdapter {
  private seq = 0
  async *stream({ messages, tools }: GenerateOptions): AsyncIterable<Chunk> {
    const last = messages[messages.length - 1]
    if (last.role === 'user' && /几点|时间/.test(last.content) && tools.some(t => t.name === 'get_time')) {
      yield { type: 'tool-call', call: { id: `call_${++this.seq}`, name: 'get_time', arguments: '{}' } }
      return
    }
    const first = messages.find(m => m.role === 'user')
    const reply = last.role === 'tool'
      ? `工具返回：${last.content}`
      : last.content === '我第一句话是什么？'
        ? `你的第一句话是：${first?.content ?? '不知道'}`
        : '你好！'
    for (const char of reply) yield { type: 'text', text: char }
  }
}
