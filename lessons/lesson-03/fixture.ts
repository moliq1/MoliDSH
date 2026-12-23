// 模拟网络：故意按字节切割，独立于 SSE 和模型工具参数的分片。
export function bytesStream(text: string, size = 1): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text)
  let offset = 0
  return new ReadableStream({ pull(controller) {
    if (offset >= bytes.length) { controller.close(); return }
    controller.enqueue(bytes.slice(offset, offset += size))
  } })
}
export function event(delta: object, finish_reason: string | null = null) {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\r\n\r\n`
}
export const end = 'data: [DONE]\r\n\r\n'
export const toolStream = event({ content: '查询中。' }) +
  event({ tool_calls: [{ index: 0, id: 'a', function: { name: 'add', arguments: '{"a":' } }, { index: 1, id: 'b', function: { name: 'get_', arguments: '{' } }] }) +
  event({ tool_calls: [{ index: 1, function: { name: 'time', arguments: '}' } }, { index: 0, function: { arguments: '12,"b":30}' } }] }) +
  event({}, 'tool_calls') + end
