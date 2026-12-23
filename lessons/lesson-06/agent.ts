import { ContextBuilder } from './context.ts'
import type { BuildInput, Built } from './context.ts'
import type { Message, ToolCall } from './types.ts'
import { groupTurns } from './history.ts'
export type Chunk = {type:'text';text:string} | {type:'tool-call';call:ToolCall}
export type Model = (request: Built) => AsyncIterable<Chunk>
export type Execute = (call: ToolCall) => Promise<string>
// The host supplies permissions; filtering model-visible schemas alone is not authorization.
export async function executeAuthorized(call: ToolCall, allowed: ReadonlySet<string>, offered: ReadonlySet<string>, execute: Execute): Promise<string> {
  if (!allowed.has(call.name) || !offered.has(call.name)) return 'DENIED: tool is not authorized for this request'
  try { return await execute(structuredClone(call)) }
  catch { return 'TOOL_ERROR: execution failed' }
}
// Teaching integration. Real execution must still use lesson 04 runtime and lesson 05 durable commits/locks.
export async function runAgent(builder: ContextBuilder, input: BuildInput, model: Model, execute: Execute, maxSteps=8) {
  const history: Message[] = structuredClone([...input.history])
  const allowed = new Set(input.allowedTools)
  for(let step=0;step<maxSteps;step++) {
    const request = builder.build({...input, history, allowedTools:allowed})
    const calls: ToolCall[]=[]
    let text=''
    for await(const chunk of model(request)) {
      if(chunk.type==='text') text+=chunk.text
      else calls.push(structuredClone(chunk.call))
    }
    // Reject duplicate IDs before any side effects. Prior IDs within active turn must not recur.
    const seen=new Set(groupTurns(history).at(-1)!.messages.flatMap(m=>m.role==='assistant'?(m.toolCalls??[]).map(c=>c.id):[]))
    for(const call of calls) {if(!call.id || seen.has(call.id)) throw new Error('Invalid tool call ID');seen.add(call.id)}
    history.push({role:'assistant',content:text,toolCalls:calls.length?calls:undefined})
    if(!calls.length) return {answer:text,history}
    const offered=new Set(request.tools.map(t=>t.name))
    for(const call of calls) {
      const content=await executeAuthorized(call,allowed,offered,execute)
      history.push({role:'tool',toolCallId:call.id,content})
    }
  }
  throw new Error('Max steps reached (teaching loop; use persistent SessionStore for recovery)')
}
