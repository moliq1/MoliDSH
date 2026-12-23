export interface ToolCall { id: string; name: string; arguments: string }
export type Schema = {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null'
  description?: string
  title?: string
  properties?: Record<string, Schema>
  required?: string[]
  additionalProperties?: boolean
  items?: Schema
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  enum?: (string | number | boolean | null)[]
}
export interface ToolSchema { name: string; description: string; parameters: Schema }
export type ErrorCode = 'UNKNOWN_TOOL' | 'INVALID_ARGUMENTS' | 'DENIED' | 'TIMEOUT' | 'CANCELLED' | 'TOOL_ERROR' | 'MIDDLEWARE_ERROR' | 'REMOTE_ERROR'
export type ToolResult = { content: string; isError: false } | { content: string; isError: true; code: ErrorCode }
export interface Execution { readonly call: ToolCall; readonly args: Record<string, unknown>; readonly sessionId?: string; readonly signal: AbortSignal }
export interface ToolDefinition extends ToolSchema {
  requiresApproval?: boolean
  parallelSafe?: boolean
  execute(args: Record<string, unknown>, exec: Execution): string | ToolResult | Promise<string | ToolResult>
}
export type Decision = { allow: true } | { allow: false; reason: string }
export const ok = (content: string): ToolResult => ({ content, isError: false })
export const fail = (code: ErrorCode, content: string): ToolResult => ({ content, isError: true, code })
