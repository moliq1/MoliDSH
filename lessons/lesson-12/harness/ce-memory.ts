import type { Reference } from './ce-types.ts'
export type Memory = { id: string; scope: string; tags: string[]; text: string }
// Scope must be obtained from authenticated host state, not from the LLM or request text.
export class MemoryStore {
  private records = new Map<string, Memory>()
  put(record: Memory) { this.records.set(JSON.stringify([record.scope,record.id]), structuredClone(record)) }
  retrieve(scope: string, query: string, limit = 3): Reference[] {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid limit')
    const q = query.toLowerCase()
    return [...this.records.values()].filter(m=>m.scope===scope)
      .map(m=>({m,score:m.tags.filter(t=>t.trim() && q.includes(t.toLowerCase())).length}))
      .filter(x=>x.score>0).sort((a,b)=>b.score-a.score || a.m.id.localeCompare(b.m.id)).slice(0,limit)
      .map(({m})=>({source:'memory:'+m.id,text:m.text}))
  }
}
