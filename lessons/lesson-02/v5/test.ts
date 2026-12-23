import { AgentLoop } from './agent.ts'
import { LlmRuntime, MockAdapter } from './llm.ts'
import { Session } from './session.ts'
import { ToolRuntime, installTime } from './tools.ts'
import type { Chunk, GenerateOptions, LlmAdapter } from './types.ts'

function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
  console.log('PASS', label)
}
let modelCalls = 0, toolCalls = 0
const mock = new MockAdapter()
const counted: LlmAdapter = {
  stream(options) { modelCalls++; return mock.stream(options) },
}
const tools = new ToolRuntime()
const uninstall = installTime(tools, () => { toolCalls++; return '12:00:00' })
const llm = new LlmRuntime(counted)
const deps = { llm, tools, systemPrompt: () => 'test' }
const agent = new AgentLoop(deps)
const session = new Session()
let delta = ''
const result = await agent.run(session, '现在几点？', s => { delta += s })
equal(result, '工具返回：12:00:00', '工具结果进入最终回答')
equal(modelCalls, 2, '两轮模型调用')
equal(toolCalls, 1, '工具只执行一次')
equal(delta, result, '流式累计等于最终回答')
equal(session.log.map(e => e.type), ['user','assistant','tool-result','assistant'], '事件顺序')
const call = session.deriveMessages()[1]
const toolResult = session.deriveMessages()[2]
if (call.role !== 'assistant' || toolResult.role !== 'tool') throw new Error('消息类型不符')
equal(call.toolCalls?.[0].id, toolResult.toolCallId, '工具调用与结果 ID 对应')
equal(await agent.run(session, '我第一句话是什么？'), '你的第一句话是：现在几点？', '同一 Session 保留历史')
equal(await agent.run(new Session(), '你好'), '你好！', '无工具直接回答')
uninstall()
equal(tools.list().length, 0, '工具注销')
equal(await agent.run(new Session(), '现在几点？'), '你好！', '模型不调用已注销工具')
const bad = await tools.execute({ id: 'bad', name: 'missing', arguments: '{}' })
equal(bad.includes('未知工具'), true, '未知工具返回错误')
installTime(tools, () => '12:00:00')
const malformed = await tools.execute({ id: 'bad-json', name: 'get_time', arguments: '{' })
equal(malformed.startsWith('工具错误:'), true, '非法 JSON 返回错误')
let repeats = 0
const forever: LlmAdapter = {
  async *stream(_options: GenerateOptions): AsyncIterable<Chunk> {
    yield { type: 'tool-call', call: { id: `loop_${++repeats}`, name: 'get_time', arguments: '{}' } }
  },
}
const limited = new AgentLoop({ ...deps, llm: new LlmRuntime(forever) }, 2)
equal(await limited.run(new Session(), 'loop'), '达到最大执行步数', '最大步数保护')
equal(repeats, 2, '达到上限后不再调用模型')
console.log('全部通过')
