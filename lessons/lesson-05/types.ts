export type ToolCall = { id: string; name: string; arguments: string }
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; content: string; toolCallId: string }
export type SessionEvent =
  | { type: 'user'; text: string }
  | { type: 'assistant'; text: string; toolCalls?: ToolCall[] }
  | { type: 'tool-result'; toolCallId: string; name: string; content: string; outcome?: 'unknown' }
  | { type: 'checkpoint'; label: string }
export type Entry = SessionEvent & { seq: number; ts: number }
export type Header = { kind: 'session'; version: 1; id: string; parent?: { id: string; through: number } }
export type Phase = 'idle' | 'model' | 'tools'
export type Projection = { messages: Message[]; phase: Phase; pending: ToolCall[]; checkpoints: { seq: number; label: string }[] }
export type Chunk = { type: 'text'; text: string } | { type: 'tool-call'; call: ToolCall }
export type Model = (messages: Message[]) => AsyncIterable<Chunk>
export type Execute = (call: ToolCall) => Promise<string> | string
