import { Context, init, type Fiber } from './index.ts'
const app = new Context()
const trace: string[] = []
const hello = (ctx: Context, config: { text: string }) => {
  trace.push(`${ctx.pluginName}#${ctx.fiber.uid}: ${config.text}`)
  ctx.effect(() => () => { trace.push(`cleanup: ${config.text}`) })
}
class Worker {
  private ctx: Context
  constructor(ctx: Context) { this.ctx = ctx }
  async [init]() { trace.push(`class: ${this.ctx.pluginName}`) }
}
const a = app.plugin(hello, { text: 'A' })
const b = app.plugin(hello, { text: 'B' })
let child!: Fiber
const parent = app.plugin({ name: 'suite', apply(ctx) {
  trace.push(`object: ${ctx.pluginName}`)
  child = ctx.plugin(Worker)
  return () => { trace.push('suite cleanup') }
}})
console.log('after mount:', trace, a.state)
await Promise.all([a.ready, b.ready, parent.ready])
await child.ready
console.log('shared runtime:', app.registry.get(hello)?.fibers.size)
function tree(f: Fiber, depth = 0) {
  console.log('  '.repeat(depth) + `${f.name}#${f.uid} (${f.state})`)
  for (const c of f.children) tree(c, depth + 1)
}
tree(app.fiber)
console.log(trace)
await parent.dispose()
console.log('after disposing suite:')
tree(app.fiber)
await app.dispose()
console.log(trace)
