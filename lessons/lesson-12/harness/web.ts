import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import type { Harness } from './app.ts'
import type { Decision, Execution } from './tool-types.ts'
const html=await readFile(new URL('./web.html',import.meta.url),'utf8')
async function body(req:IncomingMessage){let size=0;const chunks:Buffer[]=[];for await(const c of req){size+=c.length;if(size>64*1024)throw new Error('Request too large');chunks.push(c)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
function json(res:ServerResponse,value:unknown,status=200){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(value))}
export async function startWeb(h:Harness,port=3000){
  const token=randomUUID();let host='';const approvals=new Map<string,(d:Decision)=>void>();const requests=new Set<AbortController>()
  const server=createServer(async(req,res)=>{
    try{
      if(req.headers.host!==host&&req.headers.host!==host.replace('127.0.0.1','localhost'))return json(res,{error:'invalid host'},403)
      if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"});return res.end(html.replace('__LOCAL_TOKEN__',token))}
      if(req.method!=='POST'||req.headers['x-local-token']!==token|| (req.headers.origin&& !['http://'+host,'http://'+host.replace('127.0.0.1','localhost')].includes(req.headers.origin)))return json(res,{error:'forbidden'},403)
      const b=await body(req)
      if(req.url==='/api/new')return json(res,{id:await h.sessions.create()})
      if(req.url==='/api/list')return json(res,{ids:h.sessions.ids()})
      if(req.url==='/api/status')return json(res,await h.sessions.snapshot(b.id))
      if(req.url==='/api/fork')return json(res,{id:await h.sessions.fork(b.id,b.seq)})
      if(req.url==='/api/checkpoint')return json(res,await h.sessions.checkpoint(b.id,b.label))
      if(req.url==='/api/resolve')return json(res,await h.sessions.resolveUnknown(b.id,b.note))
      if(req.url==='/api/remember'){await h.sessions.snapshot(b.id);await h.memory.remember(b.id,b.tags,b.text);return json(res,{ok:true})}
      if(req.url==='/api/approve'){const resolve=approvals.get(b.approvalId);if(!resolve)return json(res,{error:'approval expired'},404);if(typeof b.allow!=='boolean')throw new Error('Invalid decision');resolve(b.allow?{allow:true}:{allow:false,reason:'user denied'});return json(res,{ok:true})}
      if(req.url!=='/api/chat')return json(res,{error:'not found'},404)
      if(typeof b.id!=='string'||(b.resume!==true&&(typeof b.input!=='string'||!b.input.trim()||b.input.length>16000)))throw new Error('Invalid input')
      const c=new AbortController();requests.add(c);res.on('close',()=>c.abort(new DOMException('client disconnected','AbortError')))
      res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-cache','x-accel-buffering':'no'});res.flushHeaders()
      const send=(event:object)=>{if(!res.destroyed&&!res.writableEnded){if(!res.write('data: '+JSON.stringify(event)+'\n\n')&&res.writableLength>256*1024){c.abort(new Error('slow client'));res.destroy()}}}
      const approve=(exec:Execution):Promise<Decision>=>new Promise(resolve=>{
        const approvalId=randomUUID();const signal=exec.signal
        const finish=(d:Decision)=>{approvals.delete(approvalId);signal.removeEventListener('abort',cancel);resolve(d)}
        const cancel=()=>finish({allow:false,reason:'cancelled'})
        if(signal.aborted){cancel();return}
        approvals.set(approvalId,finish);signal.addEventListener('abort',cancel,{once:true});send({type:'approval',approvalId,name:exec.call.name,args:exec.args})
      })
      try{const result=await h.run(b.id,b.resume===true?undefined:b.input,{signal:c.signal,onEvent:send,approve,skills:Array.isArray(b.skills)?b.skills:[]});send({type:'done',result})}catch(e){send({type:'error',message:String(e)})}finally{requests.delete(c);res.end()}
    }catch(e){if(!res.headersSent)json(res,{error:String(e)},400);else res.end()}
  })
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve()})})
  const addr=server.address();if(!addr||typeof addr==='string')throw new Error('Invalid server address');host='127.0.0.1:'+addr.port
  let closing:Promise<void>|undefined
  const close=()=>closing??=(async()=>{for(const c of requests)c.abort();await new Promise<void>((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections()})})()
  h.app.effect(()=>close,'web server')
  return {url:'http://'+host,close}
}
