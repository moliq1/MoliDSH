export type ToolCall = { id: string; name: string; arguments: string }
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string }
export type SessionEvent =
  | { type: 'user'; text: string }
  | { type: 'assistant'; text: string; toolCalls?: ToolCall[] }
  | { type: 'tool-result'; toolCallId: string; name: string; content: string }
export type Chunk = { type: 'text'; text: string } | { type: 'tool-call'; call: ToolCall }
export type ToolSchema = { name: string; description: string; parameters: object }
export type GenerateOptions = { messages: Message[]; tools: ToolSchema[] }
export interface LlmAdapter {
  stream(options: GenerateOptions): AsyncIterable<Chunk>
}
