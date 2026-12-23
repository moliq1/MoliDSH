import { SessionStore } from './store.ts'
import type { Model } from './types.ts'
const [command, id, ...rest] = process.argv.slice(2)
const store = await SessionStore.open(process.env.SESSION_DIR ?? './sessions')
const model: Model = async function* (messages) {
  const last = messages.at(-1)!
  if (last.role === 'tool') { yield {type:'text',text:`工具结果：${last.content}`}; return }
  if (/几点|时间/.test(last.content)) { yield {type:'tool-call',call:{id:crypto.randomUUID(),name:'get_time',arguments:'{}'}}; return }
  if (last.content.includes('第一句话')) { yield {type:'text',text:`第一句话：${messages.find(m=>m.role==='user')?.content ?? ''}`}; return }
  yield {type:'text',text:`收到：${last.content}`}
}
const execute = (call: {name:string}) => {
  if (call.name !== 'get_time') return 'Unknown tool'
  return new Date().toISOString()
}
function required(s: string | undefined) { if (!s) throw new Error('Session id required'); return s }
switch (command) {
  case 'new': console.log(await store.create()); break
  case 'list': console.log(store.ids().join('\n')); break
  case 'show': console.log(JSON.stringify(await store.snapshot(required(id)),null,2)); break
  case 'ask': console.log(await store.run(required(id),rest.join(' '),model,execute)); break
  case 'checkpoint': console.log((await store.checkpoint(required(id),rest.join(' '))).seq); break
  case 'fork': console.log(await store.fork(required(id),rest[0] === undefined ? undefined : Number(rest[0]))); break
  case 'unknown': console.log(await store.resolveUnknown(required(id),rest.join(' '))); break
  case 'resume': console.log(await store.run(required(id),undefined,model,execute)); break
  default: console.log('new | list | show ID | ask ID TEXT | checkpoint ID LABEL | fork ID [SEQ] | unknown ID NOTE | resume ID')
}
