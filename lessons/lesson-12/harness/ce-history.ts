import type { Message, Reference } from './ce-types.ts'
export type Turn = { messages: Message[]; complete: boolean }
// A model-ready history has no pending tool calls. A complete turn ends with a final assistant answer.
export function groupTurns(history: readonly Message[]): Turn[] {
  const turns: Turn[] = []
  let phase: 'idle' | 'model' | 'tools' = 'idle'
  let pending = new Set<string>()
  let seen = new Set<string>()
  for (const m of history) {
    if (m.role === 'system') throw new Error('System role forbidden in history')
    if (m.role === 'user') {
      if (phase !== 'idle') throw new Error('Previous turn incomplete')
      turns.push({messages: [structuredClone(m)], complete: false})
      phase = 'model'; seen = new Set(); continue
    }
    const turn = turns.at(-1)
    if (!turn) throw new Error('History must start with user')
    if (m.role === 'assistant') {
      if (phase !== 'model') throw new Error('Unexpected assistant')
      const calls = m.toolCalls ?? []
      pending = new Set()
      for (const c of calls) {
        if (!c.id || seen.has(c.id)) throw new Error('Duplicate or empty tool id')
        pending.add(c.id); seen.add(c.id)
      }
      phase = calls.length ? 'tools' : 'idle'
      turn.complete = phase === 'idle'
    } else if (m.role === 'tool') {
      if (phase !== 'tools' || !pending.delete(m.toolCallId)) throw new Error('Orphan or duplicate tool result')
      if (!pending.size) phase = 'model'
    }
    turn.messages.push(structuredClone(m))
  }
  if (phase !== 'model') throw new Error('History not ready for model (must end with user or all tool results)')
  return turns
}
const bytes = (s: string) => new TextEncoder().encode(s).length
// Unicode code points, not UTF-16 units; preserve head and tail within byte budget.
export function truncate(text: string, cap: number): string {
  if (!Number.isSafeInteger(cap) || cap < 64) throw new Error('Tool result cap must be >=64 bytes')
  if (bytes(text) <= cap) return text
  const marker = '\n[TRUNCATED: full result remains in history]\n'
  const room = cap - bytes(marker)
  const chars = Array.from(text)
  let head = '', tail = '', used = 0
  for (const c of chars) { if (used + bytes(c) > Math.floor(room / 2)) break; head += c; used += bytes(c) }
  let left = room - used
  for (let i=chars.length-1;i>=0;i--) { const c=chars[i]; if (bytes(c)>left) break; tail=c+tail; left-=bytes(c) }
  return head + marker + tail
}
export function trimTools(turn: Turn, cap: number): Turn {
  return {complete: turn.complete, messages: turn.messages.map(m => m.role === 'tool' ? {...m, content: truncate(m.content, cap)} : structuredClone(m))}
}
// Deterministic, lossy extractive summary, never executes tools or invokes a model.
// Keep tool names, not raw tool output. Treat every excerpt as untrusted reference data.
export function compact(turn: Turn, index: number): Reference {
  const user = turn.messages[0].content
  const last = turn.messages.at(-1)!.content
  const names = turn.messages.flatMap(m => m.role === 'assistant' ? (m.toolCalls ?? []).map(c=>c.name) : [])
  return {source: `history:turn-${index+1}`, text: JSON.stringify({user:truncate(user,180), assistant:truncate(last,220), tools:names.slice(0,8).map(n=>truncate(n,80))})}
}
