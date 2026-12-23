type Message = { role: 'user' | 'assistant'; content: string }
type SessionEvent = { type: 'user' | 'assistant'; text: string }

class Session {
  readonly log: (SessionEvent & { ts: number })[] = []
  append(event: SessionEvent) {
    this.log.push({ ...event, ts: Date.now() })
  }
  deriveMessages(): Message[] {
    return this.log.map(e => ({ role: e.type, content: e.text }))
  }
}

async function mockLLM(messages: Message[]): Promise<string> {
  const first = messages.find(m => m.role === 'user')
  const last = messages[messages.length - 1]
  if (last.content === '我第一句话是什么？') {
    return `你的第一句话是：${first?.content ?? '不知道'}`
  }
  return `收到：${last.content}`
}

async function runAgent(session: Session, input: string): Promise<string> {
  session.append({ type: 'user', text: input })
  const answer = await mockLLM(session.deriveMessages())
  session.append({ type: 'assistant', text: answer })
  return answer
}

const session = new Session()
console.log(await runAgent(session, '我叫小明'))
console.log(await runAgent(session, '我第一句话是什么？'))
console.log(session.log)
