const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

async function mockLLM(input: string): Promise<string> {
  await sleep(100)
  return `收到你的问题：${input}`
}

console.log('A: 调用前')
const pending = mockLLM('你好')
console.log('B: 已拿到 Promise')
const answer = await pending
console.log('C:', answer)
