import { ContextBuilder } from './ce-context.ts'
import { SystemPrompt, SkillRegistry } from './ce-prompt.ts'
import { MemoryStore } from './ce-memory.ts'
import type { Message, Budget, ToolSchema } from './ce-types.ts'
export function setup() {
  const prompt=new SystemPrompt()
  prompt.section({id:'persona',order:0,render:()=> 'You are a coding assistant. Answer accurately.'})
  prompt.section({id:'workspace',order:20,render:()=> 'Workspace: TypeScript and Node.js.'})
  const skills=new SkillRegistry()
  skills.register({id:'testing',description:'Test a change',instructions:'Write a failing test, implement the fix, then rerun tests.'})
  const memory=new MemoryStore()
  memory.put({scope:'demo',id:'ts-pref',tags:['TypeScript','测试'],text:'The user prefers TypeScript examples with tests.'})
  memory.put({scope:'other',id:'private',tags:['TypeScript'],text:'Private data from another scope.'})
  const tools: ToolSchema[]=[{name:'read_file',description:'Read a file',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}},{name:'write_file',description:'Write a file',parameters:{type:'object'}}]
  const history: Message[]=[]
  for(let i=0;i<6;i++) history.push({role:'user',content:`Task ${i}: inspect module. `+'details '.repeat(100)},{role:'assistant',content:`Module ${i} tested. `+'notes '.repeat(100)})
  history.push({role:'user',content:'检查 TypeScript 测试失败的原因。'}, {role:'assistant',content:'',toolCalls:[{id:'call-1',name:'read_file',arguments:'{"path":"test.ts"}'}]}, {role:'tool',toolCallId:'call-1',content:'FAIL: expected 42\n'+'日志🙂\n'.repeat(500)+'\nEND: assertion failed'})
  const budget:Budget={window:2400,outputReserve:500,safetyReserve:100,toolResultBytes:320,memoryBudget:200,summaryBudget:400}
  return {prompt,skills,memory,tools,history,budget,builder:new ContextBuilder(prompt,memory,skills)}
}
