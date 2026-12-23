import {createHarness} from './app.ts'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const dir=await mkdtemp(join(tmpdir(),'molidsh-demo-'))
const h=await createHarness({dataDir:dir,model:{provider:'mock'},mcp:{command:process.execPath,args:[...process.execArgv.filter(a=>a==='--experimental-strip-types'),fileURLToPath(new URL('./mcp-demo-server.ts',import.meta.url))],allowlist:['echo']}})
try{
 const id=await h.sessions.create();console.log('Session:',id)
 const trace=(e:unknown)=>console.log(JSON.stringify(e))
 console.log('RESULT',await h.run(id,'12 + 30',{onEvent:trace,skills:['math']}))
 console.log('DENY',await h.run(id,'mcp hello'))
 console.log('ALLOW',await h.run(id,'mcp hello',{approve:()=>({allow:true}),onEvent:trace}))
 await h.memory.remember(id,['math'],'Use concise math explanations.')
 const checkpoint=await h.sessions.checkpoint(id,'demo done');const branch=await h.sessions.fork(id,checkpoint.seq)
 console.log('FORK',branch,'parent',(await h.sessions.snapshot(branch)).header.parent)
 const before=h.agent.activation;await h.model.update({provider:'mock'});await h.app.flush();console.log('Agent activation',before,'->',h.agent.activation)
 console.log('Session still', (await h.sessions.snapshot(id)).phase)
}finally{await h.close();await rm(dir,{recursive:true,force:true})}
