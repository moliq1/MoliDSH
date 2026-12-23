async function ask(turnId, allow) {
  const trace = (event, data) => console.log(turnId, event, data)
  const history = [{ role: 'user', content: '现在几点？' }]
  const guard = call => allow && call.name === 'get_time'
  const get_time = () => '12:00:00'
  const mock = messages => messages.at(-1).role === 'tool'
    ? { role: 'assistant', content: messages.at(-1).content }
    : { role: 'assistant', call: { id: 'call_1', name: 'get_time' } }

  for (let step = 1; step <= 2; step++) {
    trace('model.request', { step, messages: history.length })
    const reply = mock(history)
    history.push(reply)
    if (!reply.call) {
      for (const char of reply.content) trace('delta', char)
      return history
    }
    trace('tool.call', reply.call)
    const content = guard(reply.call) ? get_time() : '未获授权'
    const result = { role: 'tool', toolCallId: reply.call.id, content }
    history.push(result)
    trace('tool.result', result)
  }
  throw new Error('step limit reached')
}
await ask('turn_1', true)
await ask('turn_2', false)
