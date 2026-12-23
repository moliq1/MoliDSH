import { Context } from './index.ts'
import './services.ts'
// Compile only. Never call this function in the demo.
function typeChecks(app: Context) {
  const model: string = app.llm.generate('hello')
  const cached: string | undefined = app.get('cache')
  app.provide('cache', 'ok')
  // @ts-expect-error known service must match its declared type
  app.provide('cache', 42)
  // @ts-expect-error Llm.generate requires a string
  app.llm.generate(42)
  // @ts-expect-error unknown service is not typed as Context property
  app.unregistered
  // @ts-expect-error optional lookup cannot be used as definitely present
  const invalid: string = app.get('cache')
  return [model, cached, invalid]
}
import './tool-runtime.ts'
function eventTypeChecks(app: Context) {
  app.on('agent/text-delta', (id, text) => { const s: string = id + text; void s })
  app.emit('agent/text-delta', 'session', 'chunk')
  app.on('tools/pre-execute', (exec, next) => exec.name ? next() : { allow: false })
  // @ts-expect-error event not declared
  app.on('unknown-event', () => {})
  // @ts-expect-error missing argument
  app.emit('agent/text-delta', 'session')
  // @ts-expect-error wrong argument type
  app.emit('agent/text-delta', 1, 'chunk')
  // @ts-expect-error middleware not broadcast event
  app.emit('tools/pre-execute', { name: 'x', args: {} })
  // @ts-expect-error incorrect middleware result
  app.on('format', () => 42)
  // @ts-expect-error invalid default result
  app.waterfall('format', 'x', () => 42)
}
