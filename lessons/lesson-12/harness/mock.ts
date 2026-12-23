import {randomUUID} from 'node:crypto'
import type {GenerateOptions,LlmAdapter,StreamChunk} from './types.ts'
export class MockAdapter implements LlmAdapter {
  async *stream(o:GenerateOptions):AsyncGenerator<StreamChunk>{
    o.signal?.throwIfAborted();const last=o.messages.at(-1)!
    if(last.role==='tool'){yield {type:'text',text:'工具结果：'};yield {type:'text',text:last.content};return}
    const text=last.content; const sum=text.match(/(-?\d+(?:\.\d+)?)\s*\+\s*(-?\d+(?:\.\d+)?)/)
    const mcp=text.match(/^mcp\s+(.+)$/i)
    const tool=sum?'add':mcp?'demo__echo':/time|时间/i.test(text)?'get_time':undefined
    if(tool&&o.tools?.some(t=>t.name===tool)){
      yield {type:'text',text:'正在调用工具。\n'}
      yield {type:'tool-call',call:{id:randomUUID(),name:tool,arguments:JSON.stringify(sum?{a:Number(sum[1]),b:Number(sum[2])}:mcp?{text:mcp[1]}:{})}};return
    }
    for(const chunk of ['离线 Mock：',text]){o.signal?.throwIfAborted();yield {type:'text',text:chunk}}
  }
}
