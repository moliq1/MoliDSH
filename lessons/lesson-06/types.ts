export type ToolCall = { id: string; name: string; arguments: string }
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; content: string; toolCallId: string }
export type ToolSchema = { name: string; description: string; parameters: object }
export type Request = { messages: Message[]; tools: ToolSchema[] }
export type CountTokens = (request: Request) => number
export type Budget = { window: number; outputReserve: number; safetyReserve: number; toolResultBytes: number; memoryBudget: number; summaryBudget: number }
export type Reference = { source: string; text: string }
