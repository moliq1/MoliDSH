import { ToolRuntime } from './runtime.ts'
import { installLocal } from './tools.ts'
import { installMcp } from './mcp.ts'
import type { McpPort } from './mcp.ts'
const runtime = new ToolRuntime(exec => {
  console.log('[approval simulator]',exec.call.name)
  return exec.call.name === 'demo__echo' ? {allow:true} : {allow:false,reason:'拒绝'}
})
installLocal(runtime)
runtime.onPre((ctx,next)=>{console.log('[pre]',ctx.call.name);return next()})
runtime.onExecute(async (ctx,next)=>{console.log('[execute >]',ctx.call.name);const result=await next();console.log('[execute <]',ctx.call.name);return result})
runtime.onPost(({exec,result},next)=>{console.log('[post]',exec.call.name,result.isError);return next()})
const mock: McpPort = {
  async listTools(){return {tools:[{name:'echo',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false}}]}},
  async callTool(name,args,signal){signal.throwIfAborted();return {content:[{type:'text',text:`remote ${name}: ${args.text}`}]}}
}
const removeMcp = await installMcp(runtime,mock,'demo',['echo'])
console.log('model schemas:',runtime.list().map(t=>t.name))
console.log(await runtime.execute({id:'1',name:'add',arguments:'{"a":12,"b":30}'}))
console.log(await runtime.execute({id:'2',name:'add',arguments:'{"a":"12","b":30}'}))
console.log(await runtime.execute({id:'3',name:'slow',arguments:'{"ms":100}'},{timeoutMs:20}))
console.log(await runtime.execute({id:'4',name:'demo__echo',arguments:'{"text":"你好"}'}))
console.log(await runtime.runBatch([{id:'5',name:'add',arguments:'{"a":1,"b":2}'},{id:'6',name:'get_time',arguments:'{}'}],{mode:'parallel',concurrency:2}))
removeMcp()
console.log('after uninstall:',runtime.list().map(t=>t.name))
