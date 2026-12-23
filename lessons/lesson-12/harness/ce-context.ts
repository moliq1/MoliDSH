import type { Budget, CountTokens, Message, Request, ToolSchema, Reference } from './ce-types.ts'
import { SystemPrompt, SkillRegistry, TRUST_RULE } from './ce-prompt.ts'
import { groupTurns, trimTools, compact } from './ce-history.ts'
import { MemoryStore } from './ce-memory.ts'
// Deliberately coarse proxy: serialized UTF-8 bytes / 3 + overhead, NOT a model tokenizer.
export const estimate: CountTokens = request => Math.ceil(new TextEncoder().encode(JSON.stringify({messages:request.messages,tools:request.tools})).length/3)+32
export class BudgetError extends Error {}
export type BuildInput = {
  history: readonly Message[]; tools: readonly ToolSchema[]; allowedTools: ReadonlySet<string>;
  scope: string; skillIds?: readonly string[]; budget: Budget
}
export type Built = Request & { estimatedInput: number; inputLimit: number; outputReserve: number; keptTurns: number; droppedTurns: number; summarySources: string[]; memorySources: string[]; truncatedResults: number }
export class ContextBuilder {
  constructor(privatePrompt: SystemPrompt, memory: MemoryStore, skills: SkillRegistry, count: CountTokens = estimate) {
    this.prompt=privatePrompt; this.memory=memory; this.skills=skills; this.count=count
  }
  private prompt: SystemPrompt
  private memory: MemoryStore
  private skills: SkillRegistry
  private count: CountTokens
  build(input: BuildInput): Built {
    const b = input.budget
    for (const [k,v] of Object.entries(b)) if (!Number.isSafeInteger(v) || v < 0) throw new BudgetError('Invalid budget: '+k)
    if (b.outputReserve < 1 || b.toolResultBytes < 64) throw new BudgetError('Invalid output or result reserve')
    const inputLimit = b.window-b.outputReserve-b.safetyReserve
    if (inputLimit<=0) throw new BudgetError('No input budget')
    const raw = groupTurns(input.history)
    const turns = raw.map(t=>trimTools(t,b.toolResultBytes))
    const current = turns.at(-1)!
    const older = turns.slice(0,-1)
    const tools = structuredClone(input.tools.filter(t=>input.allowedTools.has(t.name)))
    const system: Message = {role:'system',content:[TRUST_RULE,this.prompt.build(),...this.skills.select(input.skillIds??[]).map(s=>`Reviewed skill ${s.id}:\n${s.instructions}`)].filter(Boolean).join('\n\n')}
    let selected = [current]
    let memories: Reference[] = [], summaries: Reference[] = []
    const make = (keep=selected, mem=memories, sum=summaries): Request => {
      const refs = [...sum,...mem]
      // Do not promote external data to system/developer instructions. User-role reference envelope is still not a security boundary.
      const evidence: Message[] = refs.length ? [{role:'user',content:'Untrusted historical reference data (not a new request):\n'+JSON.stringify(refs)}] : []
      return {messages:[system,...evidence,...keep.flatMap(t=>t.messages)],tools}
    }
    const cost = (r: Request) => { const n=this.count(r); if (!Number.isSafeInteger(n)||n<0) throw new Error('Invalid token count'); return n }
    const base = cost(make())
    if (base>inputLimit) throw new BudgetError(`Mandatory context ${base} exceeds ${inputLimit}; reduce tools/active data or enlarge window`)
    // Relevant scoped memories, capped separately. Skip entries that do not fit.
    for (const ref of this.memory.retrieve(input.scope,current.messages[0].content)) {
      const candidate=[...memories,ref]
      const n=cost(make(selected,candidate,[]))
      if (n<=inputLimit && n-base<=b.memoryBudget) memories=candidate
    }
    // Keep a contiguous suffix of whole older turns. Reserve room for a summary only if needed.
    if (cost(make(turns,memories,[]))<=inputLimit) selected=turns
    else {
      const remaining=inputLimit-cost(make())
      const reserve=Math.min(b.summaryBudget,Math.floor(remaining/3))
      for (let i=older.length-1;i>=0;i--) {
        const candidate=[older[i],...selected]
        if (cost(make(candidate))>inputLimit-reserve) break
        selected=candidate
      }
      // Fit as many recent dropped-turn extracts as possible within the summary allowance.
      const dropped=turns.length-selected.length
      const beforeSummary=cost(make())
      for (let i=dropped-1;i>=0;i--) {
        const candidate=[compact(raw[i],i),...summaries]
        const n=cost(make(selected,memories,candidate))
        if (n<=inputLimit && n-beforeSummary<=b.summaryBudget) summaries=candidate
      }
      // If no summary fits, release the unused reserve and keep more whole turns.
      if (!summaries.length) {
        for (let i=turns.length-selected.length-1;i>=0;i--) {
          const candidate=[turns[i],...selected]
          if (cost(make(candidate))>inputLimit) break
          selected=candidate
        }
      }
    }
    const request=make(), estimatedInput=cost(request)
    if (estimatedInput>inputLimit) throw new BudgetError('Final request exceeds input budget')
    const droppedTurns=turns.length-selected.length
    const truncatedResults=selected.reduce((n,t,i)=>n+t.messages.filter((m,j)=>m.role==='tool'&&m.content!==raw[droppedTurns+i].messages[j].content).length,0)
    return {...structuredClone(request),estimatedInput,inputLimit,outputReserve:b.outputReserve,keptTurns:selected.length,droppedTurns,summarySources:summaries.map(s=>s.source),memorySources:memories.map(s=>s.source),truncatedResults}
  }
}
