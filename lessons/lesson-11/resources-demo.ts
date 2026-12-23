import { Context, ResourceScope, withTimeout, type Disposable } from './index.ts'
import { setTimeout as sleep } from 'node:timers/promises'
import './services.ts'
import './tool-runtime.ts'
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r }); return {promise, resolve} }
const app = new Context()
app.on('internal/status', (f, old) => { if (f.uid) console.log(`${f.name}: ${old} -> ${f.state}`) })
const entered = deferred(), gate = deferred()
let handle!: Disposable
let opened = 0
const f = app.plugin({name:'mock-mcp', apply(ctx) {
  ctx.provide('cache','mock connection')
  ctx.on('greet',()=>console.log('listener hit'))
  handle = ctx.effect(async signal => {
    console.log('begin acquiring connection')
    entered.resolve(); await gate.promise // deliberately ignores abort
    opened++; console.log('late connection opened, aborted:', signal.aborted)
    return ()=>{opened--;console.log('late connection closed')}
  },'connection')
}})
await entered.promise
console.log('provider visible:',app.get('cache'))
const d=f.dispose()
console.log('cancel requested:',f.signal.aborted)
gate.resolve(); await d; await handle()
console.log('connections:',opened,'listeners:',app.events.count('greet'))
const worker=app.plugin({name:'worker',apply(ctx){
  ctx.spawn(async signal=>{try{console.log('worker running');await sleep(60000,undefined,{signal})}finally{console.log('worker finally')}},'long job')
}})
await worker.ready; console.log('worker ready:',worker.state); await worker.dispose()
const s=new ResourceScope()
s.effect(()=>()=>{console.log('close connection')})
s.effect(()=>async()=>{console.log('unsubscribe begin');await sleep(1);console.log('unsubscribe end');throw Error('unsubscribe failed')})
try{await s.release()}catch(e){console.log('cleanup error count:',(e as AggregateError).errors.length)}
try{await withTimeout(5,signal=>sleep(60000,undefined,{signal}))}catch(e){console.log('timeout:',(e as Error).name)}
await app.dispose()
