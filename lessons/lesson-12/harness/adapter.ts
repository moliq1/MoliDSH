import type { GenerateOptions, LlmAdapter, Message, StreamChunk, ToolCall } from './types.ts'
import { readSSE } from './sse.ts'

export function toWire(message: Message) {
  if (message.role === 'tool') return { role: 'tool', content: message.content, tool_call_id: message.toolCallId }
  if (message.role === 'assistant' && message.toolCalls?.length) {
    return { role: 'assistant', content: message.content || null,
      tool_calls: message.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) }
  }
  return { role: message.role, content: message.content }
}

type ToolDelta = { index: number; id?: string; function?: { name?: string; arguments?: string } }
type WireChunk = { error?: unknown; choices?: { index?: number; finish_reason?: string | null; delta?: { content?: string | null; tool_calls?: ToolDelta[] } }[] }

// SSE -> JSON -> 文本增量 / 完整工具请求。只消费 choice 0，要求 [DONE]。
export async function* decodeChat(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamChunk> {
  const calls = new Map<number, ToolCall>()
  let done = false
  let finish: string | undefined
  for await (const data of readSSE(body)) {
    if (data === '[DONE]') { done = true; break }
    const event: WireChunk = JSON.parse(data)
    if (!event || typeof event !== 'object') throw new Error('Invalid chat chunk')
    if (event.error) throw new Error(`API stream error: ${JSON.stringify(event.error)}`)
    const choice = event.choices?.find(c => (c.index ?? 0) === 0)
    if (!choice) continue
    if (choice.finish_reason) finish = choice.finish_reason
    const delta = choice.delta
    if (!delta) continue
    if (typeof delta.content === 'string' && delta.content) yield { type: 'text', text: delta.content }
    for (const part of delta.tool_calls ?? []) {
      if (!Number.isSafeInteger(part.index) || part.index < 0) throw new Error('Invalid tool index')
      let call = calls.get(part.index)
      if (!call) { call = { id: '', name: '', arguments: '' }; calls.set(part.index, call) }
      if (part.id) {
        if (call.id && call.id !== part.id) throw new Error('Conflicting tool id')
        call.id = part.id
      }
      if (part.function?.name) call.name += part.function.name
      if (part.function?.arguments) call.arguments += part.function.arguments
    }
  }
  if (!done) throw new Error('Incomplete stream: missing [DONE]')
  if (finish && !['stop', 'tool_calls'].includes(finish)) throw new Error(`Unsuccessful finish: ${finish}`)
  if (finish === 'tool_calls' && !calls.size) throw new Error('Missing tool calls')
  const ordered = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call)
  const ids = new Set<string>()
  for (const call of ordered) {
    if (!call.id || !call.name || ids.has(call.id)) throw new Error('Missing or duplicate tool id/name')
    ids.add(call.id)
  }
  // 此处不执行工具；JSON 参数由执行层验证，错误反馈给模型。
  for (const call of ordered) yield { type: 'tool-call', call }
}

export interface AdapterConfig {
  baseURL: string // API 前缀，例如 http://localhost:11434/v1
  model: string
  apiKey?: string
  // 针对提供商的非思考模式选项，可留空；不会覆盖核心请求字段。
  extra?: { reasoning_effort?: string; thinking?: { type: 'disabled' } }
}

export class OpenAICompatibleAdapter implements LlmAdapter {
  private config: AdapterConfig
  private request: typeof fetch
  constructor(config: AdapterConfig, request: typeof fetch = fetch) {
    this.config = config
    this.request = request
  }
  async *stream(options: GenerateOptions): AsyncGenerator<StreamChunk> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'text/event-stream' }
    if (this.config.apiKey) headers.Authorization = `Bearer ${this.config.apiKey}`
    const response = await this.request(`${this.config.baseURL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST', headers, signal: options.signal,
      body: JSON.stringify({ ...this.config.extra, model: options.model ?? this.config.model,
        messages: options.messages.map(toWire), stream: true, max_tokens: options.maxTokens,
        tools: options.tools?.length ? options.tools.map(t => ({ type: 'function', function: t })) : undefined })
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`)
    if (!response.body) throw new Error('Missing response body')
    if (!response.headers.get('content-type')?.toLowerCase().includes('text/event-stream')) {
      await response.body.cancel()
      throw new Error('Expected text/event-stream')
    }
    yield* decodeChat(response.body)
  }
}
