import { Context } from '../context.ts'
import type { Fiber } from '../fiber.ts'
import { deadline } from '../resources.ts'
import { SessionStore } from './session-store.ts'
import { ContextBuilder } from './ce-context.ts'
import { SystemPrompt, SkillRegistry } from './ce-prompt.ts'
import { MemoryStore, type Memory } from './ce-memory.ts'
import type { Budget } from './ce-types.ts'
import { ToolRuntime, type Approver } from './tool-runtime.ts'
import type { Execution, Decision, ToolResult } from './tool-types.ts'
import type { LlmAdapter, GenerateOptions, StreamChunk } from './types.ts'
import { OpenAICompatibleAdapter } from './adapter.ts'
import { MockAdapter } from './mock.ts'
import { StdioMcp } from './mcp-stdio.ts'
import { installMcp } from './tool-mcp.ts'
import { readFile, appendFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
type Maybe<T> = T | Promise<T>
export type ModelConfig = { provider:'mock'|'ollama'|'deepseek'; model?:string; baseURL?:string; apiKey?:string; adapter?:LlmAdapter }
export type Config = { dataDir:string; model:ModelConfig; budget?:Budget; mcp?:{command:string;args:string[];allowlist:string[]}; skills?:{id:string;description:string;instructions:string}[] }
export const DEFAULT_BUDGET:Budget={window:8192,outputReserve:1024,safetyReserve:256,toolResultBytes:2048,memoryBudget:400,summaryBudget:500}
export type RunEvent = {type:'text';text:string}|{type:'status';status:'busy'|'idle'}|{type:'tool';name:string;id:string;result?:ToolResult}|{type:'context';estimated:number;limit:number;dropped:number}|{type:'request';step:number}
export type RunOptions = { signal?:AbortSignal; approve?:Approver; onEvent?:(e:RunEvent)=>void; skills?:string[]; timeoutMs?:number }
declare module '../context.ts' {interface Services { hLlm:LlmRuntime; hTools:ToolRuntime; hSessions:SessionStore; hContext:ContextBuilder; hMemory:LocalMemory; hSkills:SkillRegistry; hPrompt:SystemPrompt; hAgent:AgentLoop }}
declare module '../events.ts' {
  interface Events {'harness/event'(id:string,event:RunEvent):void}
  interface MiddlewareEvents {
    'harness/llm'(o:GenerateOptions,next:()=>AsyncIterable<StreamChunk>):AsyncIterable<StreamChunk>
    'harness/pre'(exec:Execution,next:()=>Maybe<Decision>):Maybe<Decision>
    'harness/execute'(exec:Execution,next:()=>Maybe<ToolResult>):Maybe<ToolResult>
    'harness/post'(exec:Execution,result:ToolResult,next:()=>Maybe<ToolResult>):Maybe<ToolResult>
  }
}
export class LocalMemory extends MemoryStore {
  constructor(privatePath:string){super();this.path=privatePath}
  private path:string
  static async open(path:string){const m=new LocalMemory(path);let text:string;try{text=await readFile(path,'utf8')}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return m;throw e}for(const l of text.split('\n').filter(Boolean)){const r=JSON.parse(l) as Memory;if(typeof r.id!=='string'||typeof r.scope!=='string'||typeof r.text!=='string'||!Array.isArray(r.tags)||!r.tags.every(t=>typeof t==='string'))throw new Error('Invalid memory');m.put(r)}return m}
  private tail=Promise.resolve()
  remember(scope:string,tags:string[],text:string){
    if(!text.trim()||text.length>2000||!tags.length||tags.length>20||tags.some(t=>!t.trim()||t.length>100))throw new Error('Invalid memory')
    const record={id:randomUUID(),scope,tags:[...tags],text};const p=this.tail.then(async()=>{await appendFile(this.path,JSON.stringify(record)+'\n',{mode:0o600,flush:true});this.put(record)});this.tail=p.catch(()=>{});return p
  }
}
export class LlmRuntime {
  constructor(privateCtx:Context,adapter:LlmAdapter){this.ctx=privateCtx;this.adapter=adapter}
  private ctx:Context;private adapter:LlmAdapter
  stream(o:GenerateOptions){return this.ctx.waterfall('harness/llm',o,()=>this.adapter.stream(o))}
}
export function createAdapter(c:ModelConfig):LlmAdapter{
  if(c.adapter)return c.adapter
  if(c.provider==='mock')return new MockAdapter()
  if(!c.model)throw new Error('MODEL is required')
  if(c.provider==='deepseek'&&!c.apiKey)throw new Error('DEEPSEEK_API_KEY required')
  return new OpenAICompatibleAdapter({model:c.model,baseURL:c.baseURL??(c.provider==='ollama'?'http://127.0.0.1:11434/v1':'https://api.deepseek.com'),apiKey:c.apiKey,extra:c.provider==='ollama'?{reasoning_effort:'none'}:{thinking:{type:'disabled'}}})
}
const modelPlugin={name:'llm-provider',apply(ctx:Context,c:ModelConfig){ctx.provide('hLlm',new LlmRuntime(ctx,createAdapter(c)))}}
const toolsPlugin={name:'tools',apply(ctx:Context){const tools=new ToolRuntime();ctx.provide('hTools',tools)
  ctx.effect(()=>tools.onPre((exec,next)=>ctx.waterfall('harness/pre',exec,next)))
  ctx.effect(()=>tools.onExecute((exec,next)=>ctx.waterfall('harness/execute',exec,next)))
  ctx.effect(()=>tools.onPost(({exec,result},next)=>ctx.waterfall('harness/post',exec,result,next)))
  ctx.effect(()=>tools.register({name:'add',description:'Add two finite numbers',parameters:{type:'object',properties:{a:{type:'number'},b:{type:'number'}},required:['a','b'],additionalProperties:false},parallelSafe:true,execute(a){const v=Number(a.a)+Number(a.b);if(!Number.isFinite(v))throw new Error('overflow');return String(v)}}))
  ctx.effect(()=>tools.register({name:'get_time',description:'Current server time in ISO 8601',parameters:{type:'object',properties:{},additionalProperties:false},parallelSafe:true,execute:()=>new Date().toISOString()}))
}}
export class AgentLoop {
  private busy=new Set<string>()
  constructor(privateCtx:Context,privateBudget:Budget){this.ctx=privateCtx;this.budget=privateBudget}
  private ctx:Context;private budget:Budget
  async run(id:string,input:string|undefined,opts:RunOptions={}):Promise<string>{
    if(this.busy.has(id))throw new Error('Session already running')
    // Capture service references and activation lifetime, not dynamic ctx after await.
    const {hSessions:sessions,hLlm:llm,hTools:tools,hContext:builder}=this.ctx
    this.busy.add(id)
    const emit=(e:RunEvent)=>{try{this.ctx.events.report('harness/event',id,e)}catch{};try{opts.onEvent?.(e)}catch{/* host observer cannot change transaction */}}
    let result='';let task:ReturnType<Context['spawn']>|undefined
    try {
      task=this.ctx.spawn(async activation=>{
        const parent=opts.signal?AbortSignal.any([activation,opts.signal]):activation
        const d=deadline(opts.timeoutMs??180_000,parent)
        try {
          d.signal.throwIfAborted();emit({type:'status',status:'busy'});let step=0;let advertised=new Set<string>()
          result=await sessions.run(id,input,(messages)=>{
            d.signal.throwIfAborted();emit({type:'request',step:++step});const schemas=tools.list();advertised=new Set(schemas.map(t=>t.name))
            const built=builder.build({history:messages.filter(m=>m.role!=='system'),tools:schemas,allowedTools:advertised,scope:id,skillIds:opts.skills,budget:this.budget})
            emit({type:'context',estimated:built.estimatedInput,limit:built.inputLimit,dropped:built.droppedTurns})
            return llm.stream({messages:built.messages,tools:built.tools,maxTokens:built.outputReserve,signal:d.signal})
          },async call=>{
            emit({type:'tool',id:call.id,name:call.name});if(!advertised.has(call.name))return '[DENIED] Tool was not advertised in this model request';const output=await tools.execute(call,{sessionId:id,signal:d.signal,approver:opts.approve,timeoutMs:30_000})
            emit({type:'tool',id:call.id,name:call.name,result:output})
            // A timed out tool could have external side effects: leave pending instead of automatic retry.
            if(output.isError&&(['TIMEOUT','CANCELLED'].includes(output.code)||(call.name.startsWith('demo__')&&['TOOL_ERROR','REMOTE_ERROR','MIDDLEWARE_ERROR'].includes(output.code))))throw new Error('Tool outcome uncertain; inspect and resolve pending call')
            return output.isError?`[${output.code}] ${output.content}`:output.content
          },{signal:d.signal,onDelta:text=>emit({type:'text',text})})
        } finally {d.close();emit({type:'status',status:'idle'})}
      },'agent request '+id)
      await task.done;return result
    }finally{this.busy.delete(id);if(task)await task.dispose()}
  }
}
export async function createHarness(config:Config){
  const app=new Context();let model:Fiber
  try{
    // Open single-writer store before publishing it; dependency ordering of other modules is intentionally shuffled.
    const sessions=await SessionStore.open(config.dataDir)
    const memory=await LocalMemory.open(join(config.dataDir,'memory.jsonl.data'))
    const agent=app.plugin({name:'agent-loop',inject:['hSessions','hLlm','hTools','hContext'],apply(ctx){ctx.provide('hAgent',new AgentLoop(ctx,config.budget??DEFAULT_BUDGET))}})
    const context=app.plugin({name:'context-builder',inject:['hMemory','hPrompt','hSkills'],apply(ctx){ctx.provide('hContext',new ContextBuilder(ctx.hPrompt,ctx.hMemory,ctx.hSkills))}})
    app.plugin({name:'session-store',apply(ctx){ctx.provide('hSessions',sessions)}})
    app.plugin({name:'memory',apply(ctx){ctx.provide('hMemory',memory)}})
    app.plugin({name:'prompt',apply(ctx){const p=new SystemPrompt();ctx.provide('hPrompt',p);ctx.effect(()=>p.section({id:'persona',order:0,render:()=> 'You are a helpful assistant. Use tools when necessary. Never repeat uncertain side-effecting actions.'}))}})
    app.plugin({name:'skills',apply(ctx){const s=new SkillRegistry();ctx.provide('hSkills',s);for(const skill of config.skills??[{id:'math',description:'Arithmetic',instructions:'Use add for addition; explain the result.'}])ctx.effect(()=>s.register(skill))}})
    const tools=app.plugin(toolsPlugin);model=app.plugin(modelPlugin,config.model)
    await app.flush();await Promise.all([agent.ready,context.ready,tools.ready,model.ready]);if(!app.get('hAgent'))throw new Error('Agent not ready')
    if(config.mcp){const mcp=app.plugin({name:'mcp-client',inject:['hTools'],async apply(ctx){
      const m=new StdioMcp(config.mcp!.command,config.mcp!.args)
      ctx.effect(()=>()=>m.close());await m.initialize(ctx.signal)
      const unregister=await installMcp(ctx.hTools,m,'demo',config.mcp!.allowlist)
      // Setup-return cleanup is tracked even when cancellation arrived while connecting.
      return unregister
    }});await mcp.ready;await app.flush()}
    return {app,model,agent,sessions,memory,run:(id:string,input:string|undefined,opts?:RunOptions)=>{const a=app.get('hAgent');if(!a)throw new Error('Agent unavailable');return a.run(id,input,opts)},close:()=>app.dispose()}
  }catch(e){await app.dispose();throw e}
}
export type Harness=Awaited<ReturnType<typeof createHarness>>
export function envConfig():Config{
  const provider=process.env.PROVIDER??'mock';if(!['mock','ollama','deepseek'].includes(provider))throw new Error('Invalid PROVIDER')
  const window=process.env.CONTEXT_WINDOW?Number(process.env.CONTEXT_WINDOW):DEFAULT_BUDGET.window
  let customMcp:Config['mcp']
  if(process.env.MCP_CONFIG){const x=JSON.parse(readFileSync(process.env.MCP_CONFIG,'utf8'));if(typeof x.command!=='string'||!x.command||!Array.isArray(x.args)||!x.args.every((a:unknown)=>typeof a==='string')||!Array.isArray(x.allowlist)||!x.allowlist.every((a:unknown)=>typeof a==='string'))throw new Error('Invalid MCP_CONFIG');customMcp=x}
  return {dataDir:process.env.DATA_DIR??'.molidsh',model:{provider:provider as ModelConfig['provider'],model:process.env.MODEL,baseURL:process.env.BASE_URL,apiKey:process.env.DEEPSEEK_API_KEY},budget:{...DEFAULT_BUDGET,window},...(customMcp?{mcp:customMcp}:process.env.MCP_DEMO==='1'?{mcp:{command:process.execPath,args:[...process.execArgv.filter(a=>a==='--experimental-strip-types'),fileURLToPath(new URL('./mcp-demo-server.ts',import.meta.url))],allowlist:['echo']}}:{})}
}
