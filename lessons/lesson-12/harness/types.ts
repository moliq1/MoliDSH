export interface ToolCall { id: string; name: string; arguments: string }
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; content: string; toolCallId: string }
export interface ToolSchema { name: string; description: string; parameters: object }
export type StreamChunk = { type: 'text'; text: string } | { type: 'tool-call'; call: ToolCall }
export interface GenerateOptions { messages: Message[]; tools?: ToolSchema[]; model?: string; maxTokens?: number; signal?: AbortSignal }
export interface LlmAdapter { stream(options: GenerateOptions): AsyncIterable<StreamChunk> }
