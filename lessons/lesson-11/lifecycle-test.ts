import test from 'node:test'
import assert from 'node:assert/strict'
import { Context, INACTIVE, type Fiber, type StandardSchema } from './index.ts'
import './services.ts'
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r }); return { promise, resolve } }
const turn = () => new Promise<void>(r => setImmediate(r))
test('independent fibers initialize concurrently; ready is local', async () => {
  const app = new Context(); const gate = deferred(), entered = deferred()
  const a = app.plugin(async () => { entered.resolve(); await gate.promise })
  await entered.promise
  const b = app.plugin(() => {})
  await b.ready; assert.equal(b.state, 'active'); assert.equal(a.state, 'loading'); assert.ok(a.inertia); assert.equal(b.inertia, undefined)
  gate.resolve(); await app.flush(); await app.dispose()
})
test('independent child can be awaited by loading parent', async () => {
  const app = new Context(); let child!: Fiber
  const parent = app.plugin(async ctx => { child = ctx.plugin(() => {}); await child.ready; assert.equal(child.state,'active') })
  await parent.ready; assert.equal(parent.state,'active'); await app.dispose(); assert.equal(child.state,'disposed')
})
test('same fiber no overlapping setup; latest configuration wins', async () => {
  const app = new Context(); const gate = deferred(), entered = deferred(); const trace:string[]=[]; let running=0, max=0
  const f = app.plugin(async (_ctx, config: string) => {
    running++; max=Math.max(max,running); trace.push('start '+config)
    if(config==='A'){entered.resolve();await gate.promise}
    running--; return ()=>{trace.push('off '+config)}
  },'A')
  await entered.promise; const a=f.update('B'), b=f.update('C'); assert.equal(f.state,'loading'); gate.resolve(); await Promise.all([a,b]);
  assert.deepEqual(trace,['start A','off A','start C']); assert.equal(max,1); assert.equal(f.activation,2); assert.equal(f.state,'active'); await app.dispose()
})
test('configuration update before setup skips obsolete callback', async () => {
  const app=new Context();const calls:string[]=[];const f=app.plugin((_ctx,c:string)=>{calls.push(c)},'A');const update=f.update('B');await update;assert.deepEqual(calls,['B']);await app.dispose()
})
test('update during unloading uses latest config',async()=>{
  const app=new Context();const gate=deferred(),entered=deferred();const trace:string[]=[];const f=app.plugin((_ctx,c:string)=>{trace.push('start '+c);return async()=>{trace.push('off '+c);if(c==='A'){entered.resolve();await gate.promise}}},'A');await f.ready;const p=f.update('B');await entered.promise;const q=f.update('C');assert.equal(f.state,'unloading');gate.resolve();await Promise.all([p,q]);assert.deepEqual(trace,['start A','off A','start C']);await app.dispose()
})
test('provider config update keeps uid, changes revision, restarts consumer',async()=>{
  const app=new Context();const calls:string[]=[];const p=app.plugin((ctx,c:string)=>{ctx.provide('cache',c)},'A');const c=app.plugin({inject:['cache'],apply(ctx){calls.push('start '+ctx.cache);return ()=>{calls.push('off '+ctx.cache)}}});await app.flush();const old=app.reflect.getImpl('cache')!;const epoch=c.appliedEpoch;await p.update('B');await app.flush();const cur=app.reflect.getImpl('cache')!;assert.equal(old.fiber.uid,cur.fiber.uid);assert.notEqual(old.revision,cur.revision);assert.notEqual(epoch,c.appliedEpoch);assert.deepEqual(calls,['start A','off A','start B']);await app.dispose()
})
test('provider withdrawal during LOADING drains stale setup before close',async()=>{
  const app=new Context();const gate=deferred(),entered=deferred();const trace:string[]=[];const p=app.plugin((ctx,c:string)=>{ctx.provide('cache',c);return ()=>{trace.push('close '+c)}},'A');await p.ready;const c=app.plugin({inject:['cache'],async apply(ctx){const v=ctx.cache;trace.push('start '+v);if(v==='A'){entered.resolve();await gate.promise}return ()=>{trace.push('off '+ctx.cache)}}});await entered.promise;const update=p.update('B');await turn();assert.equal(p.state,'unloading');assert.equal(c.state,'loading');assert.equal(app.get('cache'),undefined);gate.resolve();await update;await app.flush();assert.deepEqual(trace,['start A','off A','close A','start B']);assert.equal(c.state,'active');await app.dispose()
})
test('dispose during update wins over restart',async()=>{
  const app=new Context();const gate=deferred(),entered=deferred();const calls:string[]=[];const f=app.plugin((_ctx,c:string)=>{calls.push(c);return async()=>{entered.resolve();await gate.promise}},'A');await f.ready;const u=f.update('B');await entered.promise;const d=f.dispose();gate.resolve();await Promise.all([u,d]);assert.equal(f.state,'disposed');assert.equal(f.epoch,INACTIVE);assert.deepEqual(calls,['A']);assert.throws(()=>f.update('C'),/inactive/);await app.dispose()
})
test('failed configuration does not spin; corrected config retries',async()=>{
  const app=new Context();let ran=0;const Config:StandardSchema<number>={'~standard':{validate(v){return typeof v==='number'&&v>0?{value:v}:{issues:[{message:'positive number required'}]}}}};const f=app.plugin({Config,apply(_ctx: Context,c:number){ran+=c}},-1);await assert.rejects(f.ready,/invalid config/);assert.equal(f.state,'failed');assert.equal(ran,0);const n=f.activation;await app.flush();assert.equal(f.activation,n);await f.update(2);assert.equal(f.state,'active');assert.equal(ran,2);await app.dispose()
})
test('failed setup rolls back services and listeners; explicit restart retries',async()=>{
  const app=new Context();let attempts=0;const f=app.plugin(ctx=>{ctx.provide('cache','A');ctx.on('greet',()=>{});if(++attempts===1)throw Error('boom')});await assert.rejects(f.ready,/boom/);assert.equal(app.events.count('greet'),0);assert.equal(app.get('cache'),undefined);await f.restart();assert.equal(app.events.count('greet'),1);assert.equal(app.get('cache'),'A');assert.equal(f.state,'active');await app.dispose()
})
test('failure with falsy reason still has FAILED state',async()=>{
  const app=new Context();const f=app.plugin(()=>{throw undefined});let rejected=false;try{await f.ready}catch(e){rejected=true;assert.equal(e,undefined)}assert.equal(rejected,true);assert.equal(f.state,'failed');await app.dispose()
})
test('slow unloading does not block unrelated plugin activation',async()=>{
  const app=new Context();const gate=deferred(),entered=deferred();const f=app.plugin(()=>async()=>{entered.resolve();await gate.promise});await f.ready;const d=f.dispose();await entered.promise;const b=app.plugin(()=>{});await b.ready;assert.equal(b.state,'active');assert.equal(f.state,'unloading');gate.resolve();await d;await app.dispose()
})
test('parallel disposals and root teardown clean once',async()=>{
  const app=new Context();let cleanup=0;const p=app.plugin(ctx=>{ctx.provide('cache','A');return ()=>{cleanup++}});app.plugin({inject:['cache'],apply(){return ()=>{cleanup++}}});await app.flush();await Promise.all([p.dispose(),p.dispose(),app.dispose()]);assert.equal(cleanup,2);assert.equal(app.fiber.state,'disposed');assert.equal(app.registry.values().length,0)
})
