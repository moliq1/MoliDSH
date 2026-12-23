import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { deadline } from '../resources.ts'
import type { McpPort, RemoteTool } from './tool-mcp.ts'
// Deliberately limited MCP 2025-06-18 client. Only trusted host config may choose executable.
export class StdioMcp implements McpPort {
  private child: ChildProcessWithoutNullStreams
  private next = 0
  private pending = new Map<number, {resolve: (x: any)=>void; reject: (e: unknown)=>void}>()
  private closed: Promise<void>
  private closing?: Promise<void>
  private ended = false
  constructor(command: string, args: string[]) {
    this.child = spawn(command,args,{shell:false,stdio:'pipe',env:{PATH:process.env.PATH,HOME:process.env.HOME}})
    this.child.stderr.resume()
    this.closed = new Promise(resolve => this.child.once('close',()=>{this.ended=true;this.fail(new Error('MCP transport closed'));resolve()}))
    this.child.on('error',e=>this.fail(e)); this.child.stdin.on('error',e=>this.fail(e))
    const lines = createInterface({input:this.child.stdout,crlfDelay:Infinity})
    lines.on('line',line=>{
      try {
        if (Buffer.byteLength(line)>1_000_000) throw new Error('MCP frame too large')
        const msg=JSON.parse(line)
        if (msg.jsonrpc!=='2.0') throw new Error('Invalid JSON-RPC')
        if (typeof msg.method==='string') { // notifications ignored; server requests not supported
          if (msg.id!==undefined) this.send({jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'Method not supported'}})
          return
        }
        const p=this.pending.get(msg.id); if (!p) return
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new Error('MCP: '+String(msg.error.message)))
        else if (!Object.hasOwn(msg,'result')) p.reject(new Error('Missing MCP result'))
        else p.resolve(msg.result)
      } catch(e){this.fail(e);void this.close()}
    })
  }
  private fail(e: unknown){for(const p of this.pending.values())p.reject(e);this.pending.clear()}
  private send(msg: object){if(this.ended||this.closing)throw new Error('MCP closed');this.child.stdin.write(JSON.stringify(msg)+'\n')}
  private async rpc<T>(method: string,params: object, parent?:AbortSignal):Promise<T>{
    const d=deadline(15_000,parent);const id=++this.next
    // On cancellation, close this transport and join subprocess. No claim of remote rollback.
    const abort=()=>{void this.close()}
    try {
      d.signal.throwIfAborted();d.signal.addEventListener('abort',abort,{once:true})
      const value=await new Promise<T>((resolve,reject)=>{this.pending.set(id,{resolve,reject});try{this.send({jsonrpc:'2.0',id,method,params})}catch(e){this.pending.delete(id);reject(e)}})
      d.signal.throwIfAborted();return value
    }finally{d.close();d.signal.removeEventListener('abort',abort);if(d.signal.aborted)await this.close()}
  }
  async initialize(signal?:AbortSignal){
    const r=await this.rpc<{protocolVersion:string;capabilities:{tools?:unknown}}>('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'MoliDSH',version:'1.0'}},signal)
    if(r.protocolVersion!=='2025-06-18'||!r.capabilities?.tools)throw new Error('Unsupported MCP protocol/capabilities')
    this.send({jsonrpc:'2.0',method:'notifications/initialized'})
  }
  listTools(cursor?:string){return this.rpc<{tools:RemoteTool[];nextCursor?:string}>('tools/list',cursor?{cursor}:{})}
  callTool(name:string,args:Record<string,unknown>,signal:AbortSignal){return this.rpc<{content:unknown[];isError?:boolean}>('tools/call',{name,arguments:args},signal)}
  close():Promise<void>{
    if(this.closing)return this.closing
    this.closing=Promise.resolve().then(async()=>{
      this.child.stdin.end();if(!this.ended)this.child.kill('SIGTERM')
      const timer=setTimeout(()=>{if(!this.ended)this.child.kill('SIGKILL')},500)
      try{await this.closed}finally{clearTimeout(timer)}
    });return this.closing
  }
}
