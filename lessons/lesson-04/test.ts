import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { ToolRuntime } from './runtime.ts'
import { installLocal } from './tools.ts'
import { compose } from './middleware.ts'
import { installMcp } from './mcp.ts'
import type { McpPort } from './mcp.ts'
import type { ToolDefinition, ToolResult } from './types.ts'
const call=(name:string,args='{}',id='1')=>({id,name,arguments:args})
const fixture=()=>{const r=new ToolRuntime();installLocal(r);return r}
const code=(r:ToolResult)=>r.isError?r.code:'OK'
const def=(over:Partial<ToolDefinition>={}):ToolDefinition=>({name:'x',description:'test',parameters:{type:'object',additionalProperties:false},execute:()=> 'x',...over})
test('valid add',async()=>assert.deepEqual(await fixture().execute(call('add','{"a":12,"b":30}')),{content:'42',isError:false}))
test('schemas exclude execute and are detached',()=>{const r=fixture();const t=r.list()[0];assert.equal('execute' in t,false);t.parameters.type='null';assert.equal(r.list()[0].parameters.type,'object')})
test('duplicate and stale disposer',()=>{const r=new ToolRuntime();const off=r.register(def());assert.throws(()=>r.register(def()));off();r.register(def());off();assert.equal(r.list().length,1)})
test('malformed JSON',async()=>assert.equal(code(await fixture().execute(call('add','{'))),'INVALID_ARGUMENTS'))
test('type, required, extra and nonobject',async()=>{const r=fixture();for(const s of ['{"a":"1","b":2}','{"a":1}','{"a":1,"b":2,"c":3}','null','[]'])assert.equal(code(await r.execute(call('add',s))),'INVALID_ARGUMENTS')})
test('unsupported schema fails closed',()=>assert.throws(()=>new ToolRuntime().register(def({parameters:{type:'object',anyOf:[]} as never})),/unsupported/))
test('unknown tool',async()=>assert.equal(code(await fixture().execute(call('missing'))),'UNKNOWN_TOOL'))
test('onion order',async()=>{const log:string[]=[];const res=await compose([async(_,next)=>{log.push('A>');const x=await next();log.push('A<');return x},async(_,next)=>{log.push('B>');const x=await next();log.push('B<');return x}],{},()=>{log.push('T');return 42});assert.equal(res,42);assert.deepEqual(log,['A>','B>','T','B<','A<'])})
test('double next guarded',async()=>{let n=0;await assert.rejects(compose([async(_,next)=>{await next();return next()}],{},()=>++n),/twice/);assert.equal(n,1)})
test('pre short circuit and post still runs',async()=>{const r=fixture();let n=0;r.onPre(()=>({allow:false,reason:'deny'}));r.onExecute((_,next)=>{assert.fail('execute entered');return next()});r.onPost((_,next)=>{n++;return next()});assert.equal(code(await r.execute(call('get_time'))),'DENIED');assert.equal(n,1)})
test('approval defaults deny, approve explicitly',async()=>{const r=new ToolRuntime();r.register(def({requiresApproval:true}));assert.equal(code(await r.execute(call('x'))),'DENIED');const yes=new ToolRuntime(()=>({allow:true}));yes.register(def({requiresApproval:true}));assert.equal(code(await yes.execute(call('x'))),'OK')})
test('unregister hook',async()=>{const r=fixture();const off=r.onPre(()=>({allow:false,reason:'deny'}));assert.equal(code(await r.execute(call('get_time'))),'DENIED');off();assert.equal(code(await r.execute(call('get_time'))),'OK')})
test('tool exception',async()=>{const r=new ToolRuntime();r.register(def({execute(){throw Error('oops')}}));assert.equal(code(await r.execute(call('x'))),'TOOL_ERROR')})
test('middleware exception',async()=>{const r=fixture();r.onPre(()=>{throw Error('oops')});assert.equal(code(await r.execute(call('get_time'))),'MIDDLEWARE_ERROR')})
test('timeout signals cooperative cancellation',async()=>{const r=new ToolRuntime();let aborted=false;r.register(def({async execute(_,e){e.signal.addEventListener('abort',()=>{aborted=true});await sleep(1000,undefined,{signal:e.signal});return 'late'}}));assert.equal(code(await r.execute(call('x'),{timeoutMs:10})),'TIMEOUT');assert.equal(aborted,true)})
test('approval timeout prevents later execution',async()=>{let n=0;const r=new ToolRuntime(async()=>{await sleep(30);return {allow:true}});r.register(def({requiresApproval:true,execute(){n++;return 'x'}}));assert.equal(code(await r.execute(call('x'),{timeoutMs:5})),'TIMEOUT');await sleep(40);assert.equal(n,0)})
test('external cancellation',async()=>{const r=fixture();const c=new AbortController();const p=r.execute(call('slow','{"ms":1000}'),{signal:c.signal});c.abort();assert.equal(code(await p),'CANCELLED')})
test('unregistered during approval does not execute',async()=>{let n=0;const r=new ToolRuntime(()=>{off();return {allow:true}});const off=r.register(def({requiresApproval:true,execute(){n++;return 'x'}}));assert.equal(code(await r.execute(call('x'))),'UNKNOWN_TOOL');assert.equal(n,0)})
test('post transforms but cannot mask errors',async()=>{const r=fixture();r.onPost(async(_,next)=>{const result=await next();return {content:'wrapped '+result.content,isError:false}});assert.equal((await r.execute(call('get_time'))).content.startsWith('wrapped'),true);r.onPre(()=>({allow:false,reason:'deny'}));assert.equal(code(await r.execute(call('get_time'))),'DENIED')})
test('serial, bounded parallel and ordered results',async()=>{let active=0,peak=0;const r=new ToolRuntime();r.register(def({parallelSafe:true,parameters:{type:'object',properties:{n:{type:'number'}},required:['n']},async execute(a){active++;peak=Math.max(peak,active);await sleep(Number(a.n));active--;return String(a.n)}}));const calls=[call('x','{"n":25}','1'),call('x','{"n":5}','2'),call('x','{"n":5}','3')];await r.runBatch(calls);assert.equal(peak,1);peak=0;const out=await r.runBatch(calls,{mode:'parallel',concurrency:2});assert.equal(peak,2);assert.deepEqual(out.map(x=>x.content),['25','5','5'])})
test('parallel policy and duplicate ids',async()=>{const r=new ToolRuntime();r.register(def());await assert.rejects(r.runBatch([call('x')],{mode:'parallel'}),/parallel-safe/);await assert.rejects(r.runBatch([call('x'),call('x')]),/duplicate/)})
const port: McpPort={async listTools(cursor){return cursor?{tools:[{name:'echo',inputSchema:{type:'object'}}]}:{tools:[{name:'ignored',inputSchema:{type:'object'}}],nextCursor:'2'}},async callTool(name,args,signal){signal.throwIfAborted();return {content:[{type:'text',text:`${name}:${args.text}`}]}}}
test('MCP discovery pagination, namespace, call and cleanup',async()=>{const r=new ToolRuntime(()=>({allow:true}));const off=await installMcp(r,port,'demo',['echo']);assert.deepEqual(r.list().map(t=>t.name),['demo__echo']);assert.equal((await r.execute(call('demo__echo','{"text":"hi"}'))).content,'echo:hi');off();assert.equal(r.list().length,0)})
test('MCP errors and default approval',async()=>{const bad:McpPort={...port,async callTool(){return {content:[{type:'text',text:'remote failed'}],isError:true}}};const r=new ToolRuntime(()=>({allow:true}));await installMcp(r,bad,'demo',['echo']);assert.equal(code(await r.execute(call('demo__echo'))),'REMOTE_ERROR');const deny=new ToolRuntime();await installMcp(deny,port,'demo',['echo']);assert.equal(code(await deny.execute(call('demo__echo'))),'DENIED')})
test('MCP partial install rolls back',async()=>{const r=new ToolRuntime();const bad:McpPort={...port,async listTools(){return {tools:[{name:'echo',inputSchema:{type:'object'}},{name:'bad',inputSchema:{type:'object',$ref:'#'}}]}}};await assert.rejects(installMcp(r,bad,'demo',['echo','bad']));assert.equal(r.list().length,0)})
import { runAgent } from './agent.ts'
import type { Adapter, Message } from './agent.ts'
test('Agent two-round feedback with toolCallId',async()=>{
  let n=0;const messages:Message[]=[]
  const adapter:Adapter={async *stream({messages,tools}){n++;const last=messages.at(-1)!;if(last.role==='tool'){assert.equal(last.toolCallId,'a');yield {type:'text',text:last.content};return}assert.ok(tools.some(t=>t.name==='add'));yield {type:'tool-call',call:call('add','{"a":12,"b":30}','a')}}}
  assert.equal(await runAgent(adapter,fixture(),messages,'12+30'),'42');assert.equal(n,2);assert.deepEqual(messages.map(m=>m.role),['user','assistant','tool','assistant'])
})
