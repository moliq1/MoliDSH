import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readSSE } from './sse.ts'
import { decodeChat, OpenAICompatibleAdapter, toWire } from './adapter.ts'
import { bytesStream, end, event, toolStream } from './fixture.ts'
async function collect<T>(stream: AsyncIterable<T>): Promise<T[]> { const items: T[] = []; for await (const x of stream) items.push(x); return items }
test('SSE: 中文逐字节切割、CRLF、注释、多行 data', async () => {
  assert.deepEqual(await collect(readSSE(bytesStream(': ping\r\ndata: 中文🙂\r\ndata: second\r\n\r\ndata: next\n\n', 1))), ['中文🙂\nsecond', 'next'])
})
test('SSE: CR 和空 data', async () => { assert.deepEqual(await collect(readSSE(bytesStream('data:\r\rdata:x\r\r'))), ['', 'x']) })
test('SSE: EOF 丢弃不完整事件', async () => { assert.deepEqual(await collect(readSSE(bytesStream('data: ok\n\ndata: lost\n'))), ['ok']) })
test('SSE: 提前退出释放 reader 并取消流', async () => {
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('data: hello\n\n')) }, cancel() { cancelled = true } })
  for await (const _ of readSSE(body)) break
  assert.equal(cancelled, true); assert.equal(body.locked, false)
})
test('SSE: 非法 UTF-8 报错', async () => {
  const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array([0xff])); c.close() } })
  await assert.rejects(collect(readSSE(body)))
})
test('Adapter: 中文文本、两个交错工具、参数和名称拼接', async () => {
  assert.deepEqual(await collect(decodeChat(bytesStream(toolStream, 1))), [
    { type: 'text', text: '查询中。' },
    { type: 'tool-call', call: { id: 'a', name: 'add', arguments: '{"a":12,"b":30}' } },
    { type: 'tool-call', call: { id: 'b', name: 'get_time', arguments: '{}' } },
  ])
})
test('Adapter: usage 等无 choice 的事件忽略', async () => { assert.deepEqual(await collect(decodeChat(bytesStream('data: {"choices":[],"usage":{}}\n\n' + event({content:'ok'},'stop') + end))), [{type:'text',text:'ok'}]) })
test('Adapter: 缺 DONE 时拒绝交付工具', async () => {
  const outputs: unknown[] = []
  await assert.rejects(async () => { for await (const x of decodeChat(bytesStream(toolStream.replace(end, '')))) outputs.push(x) }, /missing \[DONE\]/)
  assert.deepEqual(outputs, [{type:'text',text:'查询中。'}])
})
test('Adapter: 截断 finish_reason', async () => { await assert.rejects(collect(decodeChat(bytesStream(event({},'length') + end))), /Unsuccessful finish/) })
test('Adapter: 错误 JSON', async () => { await assert.rejects(collect(decodeChat(bytesStream('data: {bad}\n\n' + end)))) })
test('Adapter: 无效工具 index', async () => { await assert.rejects(collect(decodeChat(bytesStream(event({tool_calls:[{index:-1}]}) + end))), /Invalid tool index/) })
test('Adapter: 缺失工具 ID', async () => { await assert.rejects(collect(decodeChat(bytesStream(event({tool_calls:[{index:0,function:{name:'add',arguments:'{}'}}]}) + end))), /Missing or duplicate/) })
test('toWire: 工具调用及结果 ID', () => { assert.deepEqual(toWire({role:'tool',content:'42',toolCallId:'a'}),{role:'tool',content:'42',tool_call_id:'a'}); assert.deepEqual(toWire({role:'assistant',content:'',toolCalls:[{id:'a',name:'add',arguments:'{}'}]}),{role:'assistant',content:null,tool_calls:[{id:'a',type:'function',function:{name:'add',arguments:'{}'}}]}) })
test('HTTP: 错误状态', async () => { const a=new OpenAICompatibleAdapter({baseURL:'http://local',model:'x'},async()=>new Response('bad',{status:400})); await assert.rejects(collect(a.stream({messages:[]})),/HTTP 400/) })
test('HTTP: AbortSignal 传递', async () => { const controller=new AbortController(); const a=new OpenAICompatibleAdapter({baseURL:'http://local',model:'x'},async(_u,i)=>{assert.equal(i?.signal,controller.signal); controller.abort(); controller.signal.throwIfAborted(); throw new Error('unreachable')}); await assert.rejects(collect(a.stream({messages:[],signal:controller.signal})),{name:'AbortError'}) })
