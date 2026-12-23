import { Context } from './index.ts'
// Compiled only by tsc. Function intentionally not invoked.
export function checkTypes(app: Context) {
  const hello = (_ctx: Context, config: { text: string }) => { console.log(config.text) }
  app.plugin(hello, { text: 'hello' })
  // @ts-expect-error config.text must be string
  app.plugin(hello, { text: 123 })
  // @ts-expect-error required config missing
  app.plugin(hello)
  const child = app.extend({ project: 'MoliDSH' })
  const value: string = child.project
  const label: string = child.pluginName
  return { value, label }
}
