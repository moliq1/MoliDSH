import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, appendFile, readFile, writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionStore } from './session-store.ts'
import { replay } from './session-projection.ts'
import type { Model, ToolCall } from './session-types.ts'
const call: ToolCall = { id: 'c1', name: 'get_time', arguments: '{}' }
const echo: Model = async function* (messages) { yield { type: 'text', text: messages.at(-1)!.content } }
const askTime: Model = async function* (messages) {
  if (messages.at(-1)!.role === 'tool') yield { type: 'text', text: messages.at(-1)!.content }
  else yield { type: 'tool-call', call }
}
async function fixture(work: (store: SessionStore, root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'lesson05-'))
  try { await work(await SessionStore.open(root), root) }
  finally { await rm(root, { recursive: true, force: true }) }
}
const noTool = () => { throw new Error('unexpected tool') }

test('1. empty session persists across reopen', () => fixture(async (s, root) => {
  const id = await s.create(); assert.equal((await s.snapshot(id)).phase, 'idle')
  const restored = await SessionStore.open(root); assert.deepEqual(restored.ids(), [id])
}))
test('2. complete tool loop and projection', () => fixture(async s => {
  const id = await s.create(); let executed = 0
  assert.equal(await s.run(id, 'time?', askTime, () => { executed++; return '12:00' }), '12:00')
  const snap = await s.snapshot(id)
  assert.equal(executed, 1); assert.deepEqual(snap.messages.map(m => m.role), ['user','assistant','tool','assistant'])
  assert.equal(snap.phase, 'idle'); assert.deepEqual(snap.entries.map(e => e.seq), [1,2,3,4])
}))
test('3. stream deltas persisted as final assistant only', () => fixture(async s => {
  const id = await s.create(); let visible = ''
  const model: Model = async function* () { yield {type:'text',text:'你'}; yield {type:'text',text:'好'} }
  assert.equal(await s.run(id, 'hi', model, noTool, {onDelta: t=>visible+=t}), '你好')
  assert.equal(visible, '你好'); assert.equal((await s.snapshot(id)).entries.length, 2)
}))
test('4. replay after restart retains unicode and multiline', () => fixture(async (s, root) => {
  const id = await s.create(); await s.run(id, '你好\n🙂', echo, noTool)
  const before = await s.snapshot(id); const restored = await SessionStore.open(root)
  assert.deepEqual(await restored.snapshot(id), before)
  assert.equal((await readFile(join(root,id+'.jsonl'),'utf8')).split('\n').length, 4)
}))
test('5. checkpoint does not leak into model context', () => fixture(async s => {
  const id = await s.create(); await s.run(id,'hello',echo,noTool)
  const cp = await s.checkpoint(id,'stable'); const v = await s.snapshot(id)
  assert.equal(cp.seq,3); assert.equal(v.messages.length,2); assert.deepEqual(v.checkpoints,[{seq:3,label:'stable'}])
}))
test('6. branch copies only prefix and is independent after reopen', () => fixture(async (s,root) => {
  const id=await s.create(); await s.run(id,'base',echo,noTool); const cp=await s.checkpoint(id,'fork')
  await s.run(id,'main',echo,noTool); const child=await s.fork(id,cp.seq); await s.run(child,'child',echo,noTool)
  const restored=await SessionStore.open(root); const a=await restored.snapshot(id), b=await restored.snapshot(child)
  assert.deepEqual(b.header.parent,{id,through:3}); assert.deepEqual(a.entries.slice(0,3),b.entries.slice(0,3));
  assert.equal(a.messages.at(-1)?.content,'main'); assert.equal(b.messages.at(-1)?.content,'child')
}))
test('7. reject unsafe branch and checkpoint at pending tool', () => fixture(async s => {
  const id=await s.create(); await s.append(id,{type:'user',text:'x'}); await s.append(id,{type:'assistant',text:'',toolCalls:[call]})
  await assert.rejects(s.fork(id),/completed turn/); await assert.rejects(s.checkpoint(id,'x'),/completed turn/)
  await assert.rejects(s.fork(id,9),/Invalid branch point/)
}))
test('8. reject out-of-order, duplicate and wrong tool results', () => fixture(async s => {
  const id=await s.create(); await s.append(id,{type:'user',text:'x'}); await assert.rejects(s.append(id,{type:'assistant',text:'',toolCalls:[call,call]}),/Duplicate/)
  const other={...call,id:'c2'}; await s.append(id,{type:'assistant',text:'',toolCalls:[call,other]})
  await assert.rejects(s.append(id,{type:'tool-result',toolCallId:'c2',name:'get_time',content:'x'}),/Unexpected/)
  await s.append(id,{type:'tool-result',toolCallId:'c1',name:'get_time',content:'x'})
  await assert.rejects(s.append(id,{type:'tool-result',toolCallId:'c1',name:'get_time',content:'x'}),/Unexpected/)
  assert.equal((await s.snapshot(id)).pending[0].id,'c2')
}))
test('9. pending tool recovery never automatically reruns tool', () => fixture(async (s,root) => {
  const id=await s.create(); let executed=0
  await assert.rejects(s.run(id,'time?',askTime,()=>{executed++;throw new Error('lost response')}),/lost response/)
  const restored=await SessionStore.open(root); assert.equal((await restored.snapshot(id)).phase,'tools')
  await assert.rejects(restored.run(id,undefined,askTime,noTool),/Resume requires/)
  await restored.resolveUnknown(id,'manual inspection needed')
  assert.match(await restored.run(id,undefined,askTime,noTool),/OUTCOME_UNKNOWN/); assert.equal(executed,1)
}))
test('10. resume model phase after interrupted model stream', () => fixture(async (s,root) => {
  const id=await s.create(); const fail: Model=async function*(){yield {type:'text',text:'partial'};throw new Error('network')}
  await assert.rejects(s.run(id,'hello',fail,noTool),/network/)
  const restored=await SessionStore.open(root); assert.equal((await restored.snapshot(id)).phase,'model')
  assert.equal(await restored.run(id,undefined,echo,noTool),'hello'); assert.equal((await restored.snapshot(id)).entries.length,2)
}))
test('11. same-session runs serialize entire turn', () => fixture(async s => {
  const id=await s.create(); const trace:string[]=[]
  const model: Model=async function*(m){const x=m.at(-1)!.content; trace.push('start:'+x); await new Promise(r=>setTimeout(r,5)); trace.push('end:'+x);yield {type:'text',text:x}}
  await Promise.all([s.run(id,'A',model,noTool),s.run(id,'B',model,noTool)])
  assert.deepEqual(trace,['start:A','end:A','start:B','end:B']); assert.deepEqual((await s.snapshot(id)).messages.map(m=>m.content),['A','A','B','B'])
}))
test('12. distinct sessions can run concurrently with isolated messages', () => fixture(async s => {
  const [a,b]=await Promise.all([s.create(),s.create()]); let active=0,peak=0
  let release!:()=>void; const gate=new Promise<void>(r=>release=r)
  const model:Model=async function*(m){active++;peak=Math.max(peak,active);if(active===2)release();await gate;active--;yield {type:'text',text:m.at(-1)!.content}}
  const outputs=await Promise.all([s.run(a,'A',model,noTool),s.run(b,'B',model,noTool)])
  assert.deepEqual(outputs,['A','B']);assert.equal(peak,2);assert.deepEqual((await s.snapshot(a)).messages.map(m=>m.content),['A','A'])
}))
test('13. snapshots and caller events cannot mutate history', () => fixture(async s => {
  const id=await s.create();const e={type:'user' as const,text:'original'};const p=s.append(id,e);e.text='changed';await p
  const snap=await s.snapshot(id);snap.entries.length=0;snap.messages[0].content='bad';assert.equal((await s.snapshot(id)).messages[0].content,'original')
}))
test('14. failed validation does not poison queue', () => fixture(async s => {
  const id=await s.create();await assert.rejects(s.append(id,{type:'assistant',text:'bad'}),/not expected/);assert.equal(await s.run(id,'ok',echo,noTool),'ok')
}))
test('15. torn tail is rejected, never silently truncated', () => fixture(async (s,root) => {
  const id=await s.create();await appendFile(join(root,id+'.jsonl'),'{"seq":');await assert.rejects(SessionStore.open(root),/Torn/)
}))
test('16. corrupted sequence is rejected', () => fixture(async (s,root) => {
  const id=await s.create();await s.run(id,'hello',echo,noTool);const path=join(root,id+'.jsonl');const text=await readFile(path,'utf8');await writeFile(path,text.replace('"seq":2','"seq":4'));await assert.rejects(SessionStore.open(root),/Non-contiguous/)
}))
test('17. replay validates event shape and has no side effects', () => {
  assert.throws(()=>replay([{seq:1,ts:0,type:'user',text:3} as never]),/Expected string/)
  const e=[{seq:1,ts:0,type:'user' as const,text:'hi'}];assert.deepEqual(replay(e),replay(e));assert.equal(e.length,1)
})
test('18. failed persistence does not commit and poisons writer', () => fixture(async (s,root) => {
  const id=await s.create();await unlink(join(root,id+'.jsonl'));await assert.rejects(s.append(id,{type:'user',text:'x'}));await assert.rejects(s.snapshot(id),/uncertain/)
}))
test('19. step limit leaves resumable model phase', () => fixture(async s=>{
  const id=await s.create();await assert.rejects(s.run(id,'time?',askTime,()=> '12:00',{maxSteps:1}),/Step limit/);assert.equal((await s.snapshot(id)).phase,'model');assert.equal(await s.run(id,undefined,askTime,noTool),'12:00')
}))

test('20. separate CLI processes recover persisted session', async () => {
  const { spawnSync } = await import('node:child_process')
  const root = await mkdtemp(join(tmpdir(),'moli05-cli-'))
  try {
    function cli(...args:string[]) {
      const r=spawnSync(process.execPath,[...process.execArgv, new URL('./cli.ts',import.meta.url).pathname,...args],{encoding:'utf8',env:{...process.env,DATA_DIR:root,PROVIDER:"mock",MCP_DEMO:"0",MCP_CONFIG:""}})
      assert.equal(r.status,0,r.stderr);return r.stdout.trim()
    }
    const id=cli('new'); assert.match(cli('ask',id,'hello'),/hello/)
    const snapshot=JSON.parse(cli('show',id)); assert.deepEqual(snapshot.messages.map((m:{content:string})=>m.content),['hello','离线 Mock：hello'])
  } finally { await rm(root,{recursive:true,force:true}) }
})
