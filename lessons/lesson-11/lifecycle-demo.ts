import { Context } from './index.ts'
import './services.ts'
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r }); return { promise, resolve } }
const app = new Context()
app.on('internal/status', (f, old) => console.log(`${f.name}#${f.uid}: ${old} -> ${f.state}`))
const entered = deferred(), gate = deferred()
const provider = app.plugin({name:'model', async apply(ctx: Context, config: string) {
  console.log('setup model', config)
  ctx.provide('cache', config)
  if (config === 'A') { entered.resolve(); await gate.promise }
  return () => { console.log('cleanup model', config) }
}}, 'A')
const consumer = app.plugin({name:'agent', inject:['cache'], apply(ctx) {
  console.log('agent sees', ctx.cache)
  return () => { console.log('cleanup agent', ctx.cache) }
}})
await entered.promise
const logger = app.plugin({name:'logger', apply() { console.log('independent logger ready') }})
await logger.ready
console.log('while model waits:', provider.state, consumer.state, logger.state)
const u1 = provider.update('B'), u2 = provider.update('C')
gate.resolve()
await Promise.all([u1,u2]); await app.flush()
console.log('after updates:', app.cache, 'provider uid:', provider.uid, 'consumer epoch:', consumer.appliedEpoch)
await provider.update('D'); await app.flush()
console.log('after hot reload:', app.cache, 'provider uid:', provider.uid, 'consumer epoch:', consumer.appliedEpoch)
await app.dispose()
