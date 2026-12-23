type ToolCall = { id: string; name: string; arguments: string }
type Chunk = { type: 'text'; text: string } | { type: 'tool-call'; call: ToolCall }
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

async function* mockStream(hasToolResult: boolean): AsyncIterable<Chunk> {
  if (!hasToolResult) {
    yield { type: 'tool-call', call: { id: 'call_1', name: 'get_time', arguments: '{}' } }
    return
  }
  for (const text of ['已经', '获取', '时间。']) {
    await sleep(80)
    yield { type: 'text', text }
  }
}

async function runAgent(onDelta: (text: string) => void): Promise<string> {
  let hasToolResult = false
  for (let step = 1; step <= 8; step++) {
    let text = ''
    const calls: ToolCall[] = []
    for await (const chunk of mockStream(hasToolResult)) {
      if (chunk.type === 'text') {
        text += chunk.text
        onDelta(chunk.text)
      } else {
        calls.push(chunk.call)
      }
    }
    if (!calls.length) return text
    for (const call of calls) {
      if (call.name !== 'get_time') throw new Error('未知工具')
      console.log('工具结果:', new Date().toLocaleString('zh-CN'))
      hasToolResult = true
    }
  }
  return '达到最大执行步数'
}

const answer = await runAgent(delta => console.log('delta:', delta))
console.log('final:', answer)
