import { setup } from './fixture.ts'
import { runAgent } from './agent.ts'
import type { Model } from './agent.ts'
const {builder,tools,budget}=setup()
let requests=0, executed=0
const model:Model=async function*(request) {
  requests++
  console.log('request',requests,'estimated input:',request.estimatedInput,'visible tools:',request.tools.map(t=>t.name))
  if(requests===1) {
    yield {type:'tool-call',call:{id:'c1',name:'read_file',arguments:'{"path":"test.ts"}'}}
    yield {type:'tool-call',call:{id:'c2',name:'write_file',arguments:'{}'}}
  } else {
    yield {type:'text',text:'Read-only inspection complete. Write request was denied.'}
  }
}
const r=await runAgent(builder,{history:[{role:'user',content:'Inspect TypeScript test'}],tools,budget,allowedTools:new Set(['read_file']),scope:'demo'},model,async call=>{executed++; return 'Mock result for '+call.name})
console.log('executed:',executed,'answer:',r.answer)
console.log('raw history:',JSON.stringify(r.history,null,2))
