import { OpenAICompatibleAdapter } from './adapter.ts'
import { AgentLoop, Session, makeTools } from './agent.ts'
const model = process.env.MODEL
if (!model) throw new Error('Set MODEL to the exact model tag from ollama list')
const provider = process.env.PROVIDER ?? 'ollama'
if (provider !== 'ollama' && provider !== 'deepseek') throw new Error('PROVIDER must be ollama or deepseek')
const deepseek = provider === 'deepseek'
const apiKey = process.env.API_KEY
if (deepseek && !apiKey) throw new Error('Set API_KEY for DeepSeek')
const adapter = new OpenAICompatibleAdapter({
  baseURL: process.env.BASE_URL ?? (deepseek ? 'https://api.deepseek.com' : 'http://127.0.0.1:11434/v1'),
  model, apiKey,
  extra: deepseek ? { thinking: { type: 'disabled' } } : { reasoning_effort: 'none' },
})
const signal = AbortSignal.timeout(Number(process.env.TIMEOUT_MS ?? 180000))
const session = new Session()
const input = process.argv.slice(2).join(' ') || '请调用 get_time 查询当前真实 UTC 时间，然后告诉我结果。'
try {
  const answer = await new AgentLoop(adapter, makeTools()).run(session, input, signal,
    text => { process.stdout.write(text) }, call => { console.error(`\n[tool] ${call.name} ${call.arguments}`) })
  console.log('\n[done]', answer ? '' : '(empty text)')
  console.error('[roles]', session.messages.map(m => m.role).join(' -> '))
} catch (error) { console.error('\n[error]', error); process.exitCode = 1 }
