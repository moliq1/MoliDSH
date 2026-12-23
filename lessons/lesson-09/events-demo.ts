import { Context } from './index.ts'
import { EventToolRuntime } from './tool-runtime.ts'
const app = new Context()
app.on('internal/status', (f, old) => console.log(`${f.name}: ${old} -> ${f.state}`))
app.on('tools/result', (exec, result) => console.log('result', exec.name, result))
app.plugin(EventToolRuntime)
app.plugin({ name: 'time', inject: ['toolRuntime'], apply(ctx) {
  ctx.effect(() => ctx.toolRuntime.register({ name: 'get_time', execute: () => '12:00:00 (mock)' }))
}})
const guard = app.plugin({ name: 'guard', apply(ctx) {
  ctx.on('tools/pre-execute', (exec, next) => exec.name === 'get_time' ? { allow: false, reason: 'demo policy' } : next())
}})
app.plugin({ name: 'trace', apply(ctx) {
  ctx.on('tools/execute', async (exec, next) => {
    console.log('before', exec.name)
    try { return await next() } finally { console.log('after', exec.name) }
  })
  ctx.on('tools/post-execute', async (_exec, _result, next) => { const result = await next(); return { ...result, content: `[audit] ${result.content}` } })
}})
await app.flush()
const exec = { name: 'get_time', args: {} }
console.log('--- guard installed ---')
await app.toolRuntime.execute(exec)
await guard.dispose()
console.log('--- guard removed ---')
await app.toolRuntime.execute(exec)
await app.dispose()
