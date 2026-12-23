import { LlmRuntime, MockAdapter } from './llm.ts'
import { ToolRuntime, installTime } from './tools.ts'
import { AgentLoop } from './agent.ts'
import { Session } from './session.ts'

const llm = new LlmRuntime(new MockAdapter())
const tools = new ToolRuntime()
installTime(tools)
const agent = new AgentLoop({ llm, tools, systemPrompt: () => '你是一个助手，需要时使用工具。' })
const session = new Session()
let visible = ''
const answer = await agent.run(session, '现在几点？', delta => { visible += delta })
console.log('流式累计:', visible)
console.log('最终回答:', answer)
console.log('会话日志:', session.log)
console.log(await agent.run(session, '我第一句话是什么？'))
