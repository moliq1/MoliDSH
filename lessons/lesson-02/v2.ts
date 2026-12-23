type ToolCall = { id: string; name: string; arguments: string }
type Message =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string }
type Response =
  | { type: 'text'; text: string }
  | { type: 'tool-call'; call: ToolCall }

type Tool = (args: unknown) => string | Promise<string>
const tools = new Map<string, Tool>([
  ['get_time', () => new Date().toLocaleString('zh-CN')],
])

async function mockLLM(messages: Message[], available: string[]): Promise<Response> {
  const last = messages[messages.length - 1]
  if (last.role === 'tool') {
    return { type: 'text', text: `现在的时间是：${last.content}` }
  }
  if (/几点|时间/.test(last.content) && available.includes('get_time')) {
    return { type: 'tool-call', call: { id: 'call_1', name: 'get_time', arguments: '{}' } }
  }
  return { type: 'text', text: '你好！' }
}

async function runAgent(input: string): Promise<string> {
  const messages: Message[] = [{ role: 'user', content: input }]
  for (let step = 1; step <= 8; step++) {
    console.log('模型调用:', step)
    const response = await mockLLM(messages, [...tools.keys()])
    if (response.type === 'text') {
      messages.push({ role: 'assistant', content: response.text })
      return response.text
    }
    const call = response.call
    messages.push({ role: 'assistant', content: '', toolCalls: [call] })
    let result: string
    try {
      const args: unknown = JSON.parse(call.arguments)
      const tool = tools.get(call.name)
      if (!tool) throw new Error(`未知工具: ${call.name}`)
      console.log('执行工具:', call.name)
      result = await tool(args)
    } catch (error) {
      result = `工具错误: ${String(error)}`
    }
    messages.push({ role: 'tool', toolCallId: call.id, content: result })
  }
  return '达到最大执行步数'
}

console.log(await runAgent('现在几点？'))
