// 数据层 SSE parser：只解析 data 字段，其他字段（event/id/retry）忽略。
// 处理 UTF-8 分片、LF/CRLF/CR、多行 data、注释以及提前停止的资源回收。
export async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let line = ''
  let data: string[] = []
  let skipLF = false
  let ended = false

  function acceptLine(value: string): string | undefined {
    if (value === '') {
      if (!data.length) return undefined
      const event = data.join('\n')
      data = []
      return event
    }
    if (value.startsWith(':')) return undefined
    const colon = value.indexOf(':')
    const field = colon < 0 ? value : value.slice(0, colon)
    let content = colon < 0 ? '' : value.slice(colon + 1)
    if (content.startsWith(' ')) content = content.slice(1)
    if (field === 'data') data.push(content)
    return undefined
  }

  function* feed(text: string): Generator<string> {
    for (const char of text) {
      if (skipLF) {
        skipLF = false
        if (char === '\n') continue
      }
      if (char === '\r' || char === '\n') {
        skipLF = char === '\r'
        const event = acceptLine(line)
        line = ''
        if (event !== undefined) yield event
      } else {
        line += char
      }
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        ended = true
        yield* feed(decoder.decode()) // flush UTF-8 decoder
        break
      }
      yield* feed(decoder.decode(value, { stream: true }))
    }
    // SSE 规范：EOF 前没有空行结束的事件不派发。
  } finally {
    try { if (!ended) await reader.cancel() } catch { /* 保留原始异常 */ }
    finally { reader.releaseLock() }
  }
}
