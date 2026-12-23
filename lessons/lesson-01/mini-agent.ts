type Message =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string }
  | { role: 'assistant'; toolCall: string }
  | { role: 'tool'; content: string }

type ModelResponse =
  | { type: 'text'; text: string }
  | { type: 'tool-call'; name: string }

const tools = new Map<string, () => string>([
  ['get_time', () => new Date().toLocaleString()],
])

async function mockLLM(messages: Message[]): Promise<ModelResponse> {
  const last = messages[messages.length - 1]
  if (last.role === 'tool') {
    return { type: 'text', text: '现在的时间是 ' + last.content }
  }
  return { type: 'tool-call', name: 'get_time' }
}

async function runAgent(input: string) {
  const messages: Message[] = [{ role: 'user', content: input }]
  for (let step = 0; step < 8; step++) {
    const response = await mockLLM(messages)
    if (response.type === 'text') {
      messages.push({ role: 'assistant', content: response.text })
      return response.text
    }
    messages.push({ role: 'assistant', toolCall: response.name })
    const tool = tools.get(response.name)
    messages.push({
      role: 'tool',
      content: tool ? tool() : '未知工具',
    })
  }
  return '达到最大执行步数'
}

console.log(await runAgent('现在几点？'))
