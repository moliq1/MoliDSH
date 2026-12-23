import type { Entry, Projection, SessionEvent, ToolCall } from './session-types.ts'

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected object')
  return value as Record<string, unknown>
}
function str(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected string')
  return value
}
function nonempty(value: unknown): string {
  const s = str(value)
  if (!s.trim()) throw new Error('Expected nonempty string')
  return s
}
function call(value: unknown): ToolCall {
  const c = record(value)
  return { id: nonempty(c.id), name: nonempty(c.name), arguments: str(c.arguments) }
}
// Validate unknown data from disk or JS callers, then copy only supported fields.
export function parseEvent(value: unknown): SessionEvent {
  const e = record(value)
  switch (e.type) {
    case 'user': return { type: 'user', text: str(e.text) }
    case 'assistant': {
      if (e.toolCalls !== undefined && !Array.isArray(e.toolCalls)) throw new Error('Invalid toolCalls')
      return { type: 'assistant', text: str(e.text), ...(e.toolCalls === undefined ? {} : { toolCalls: e.toolCalls.map(call) }) }
    }
    case 'tool-result': {
      if (e.outcome !== undefined && e.outcome !== 'unknown') throw new Error('Invalid outcome')
      return { type: 'tool-result', toolCallId: nonempty(e.toolCallId), name: nonempty(e.name), content: str(e.content), ...(e.outcome === 'unknown' ? { outcome: 'unknown' as const } : {}) }
    }
    case 'checkpoint': return { type: 'checkpoint', label: nonempty(e.label) }
    default: throw new Error('Unknown event type')
  }
}
export function parseEntry(value: unknown): Entry {
  const e = record(value)
  if (typeof e.seq !== 'number' || !Number.isSafeInteger(e.seq) || e.seq < 1) throw new Error('Invalid seq')
  if (typeof e.ts !== 'number' || !Number.isSafeInteger(e.ts) || e.ts < 0) throw new Error('Invalid ts')
  return { ...parseEvent(e), seq: e.seq, ts: e.ts }
}

// Pure projection: no disk, model or tool calls. Replaying is not re-execution.
export function replay(entries: readonly Entry[]): Projection {
  const state: Projection = { phase: 'idle', messages: [], pending: [], checkpoints: [] }
  for (const [i, raw] of entries.entries()) {
    const e = parseEntry(raw)
    if (e.seq !== i + 1) throw new Error('Non-contiguous sequence')
    switch (e.type) {
      case 'user':
        if (state.phase !== 'idle') throw new Error('Previous turn incomplete')
        state.messages.push({ role: 'user', content: e.text })
        state.phase = 'model'
        break
      case 'assistant': {
        if (state.phase !== 'model') throw new Error('Assistant not expected')
        const calls = e.toolCalls ?? []
        if (new Set(calls.map(c => c.id)).size !== calls.length) throw new Error('Duplicate tool call id')
        state.messages.push({ role: 'assistant', content: e.text, ...(calls.length ? { toolCalls: structuredClone(calls) } : {}) })
        state.pending = calls
        state.phase = calls.length ? 'tools' : 'idle'
        break
      }
      case 'tool-result': {
        const next = state.pending[0]
        if (state.phase !== 'tools' || !next || next.id !== e.toolCallId || next.name !== e.name) throw new Error('Unexpected tool result (expected next pending call)')
        const content = e.outcome === 'unknown' ? `[OUTCOME_UNKNOWN: do not retry automatically] ${e.content}` : e.content
        state.messages.push({ role: 'tool', toolCallId: e.toolCallId, content })
        state.pending.shift()
        state.phase = state.pending.length ? 'tools' : 'model'
        break
      }
      case 'checkpoint':
        if (state.phase !== 'idle') throw new Error('Checkpoint requires completed turn')
        state.checkpoints.push({ seq: e.seq, label: e.label })
        break
    }
  }
  return state
}
