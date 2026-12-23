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
