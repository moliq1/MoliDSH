import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionStore } from './store.ts'
import type { Model } from './types.ts'
const model: Model = async function* (messages) {
  const last = messages.at(-1)!
  if (last.role === 'tool') { yield { type: 'text', text: `时间：${last.content}` }; return }
  if (last.content.includes('几点')) { yield { type: 'tool-call', call: { id: 'call_1', name: 'get_time', arguments: '{}' } }; return }
  yield { type: 'text', text: `收到：${last.content}` }
}
const root = await mkdtemp(join(tmpdir(), 'moli05-'))
try {
  let store = await SessionStore.open(root)
  const id = await store.create()
  console.log(await store.run(id, '现在几点？', model, () => '12:00:00'))
  const cp = await store.checkpoint(id, 'before experiment')
  await store.run(id, '主线方案', model, () => '')
  // Simulated restart: abandon the first store before opening another.
  store = await SessionStore.open(root)
  const child = await store.fork(id, cp.seq)
  await store.run(child, '分支方案', model, () => '')
  for (const sid of [id, child]) {
    const s = await store.snapshot(sid)
    console.log(s.header, s.phase, s.messages)
  }
  const recovery = await store.create()
  try { await store.run(recovery, '现在几点？', model, () => { throw new Error('模拟工具执行中断') }) }
  catch (e) { console.log(String(e)) }
  store = await SessionStore.open(root)
  console.log('待确认工具:', (await store.snapshot(recovery)).pending)
  await store.resolveUnknown(recovery, '操作者未能确认执行结果，不自动重试')
  console.log('恢复:', await store.run(recovery, undefined, model, () => { throw new Error('Should not retry') }))
} finally { await rm(root, { recursive: true, force: true }) }
