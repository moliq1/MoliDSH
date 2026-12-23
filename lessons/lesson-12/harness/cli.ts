import {createInterface} from 'node:readline/promises'
import {stdin,stdout} from 'node:process'
import {createHarness,envConfig} from './app.ts'
const h=await createHarness(envConfig())
const [command,session,...args]=process.argv.slice(2)
if(command){
  try{
    if(command==='new')console.log(await h.sessions.create())
    else if(command==='show'&&session)console.log(JSON.stringify(await h.sessions.snapshot(session)))
    else if(command==='ask'&&session&&args.length)console.log(await h.run(session,args.join(' ')))
    else if(command==='resume'&&session)console.log(await h.run(session,undefined))
    else throw new Error('Usage: cli [new | show ID | ask ID TEXT | resume ID]')
  }finally{await h.close()}
}else{
const rl=createInterface({input:stdin,output:stdout});let id=process.env.SESSION_ID??await h.sessions.create();let controller:AbortController|undefined
let stopping=false
rl.on('SIGINT',()=>{if(controller)controller.abort(new DOMException('user cancelled','AbortError'));else{stopping=true;rl.close()}})
console.log('MoliDSH | session '+id+'\n/help for commands')
try{
  while(!stopping){
    let line:string;try{line=await rl.question('You> ')}catch{break}if(!line.trim())continue
    try{
      if(line==='/quit')break
      if(line==='/help'){console.log('/new /list /use ID /status /checkpoint LABEL /fork [SEQ] /resolve NOTE /resume /remember TAG1,TAG2 TEXT /quit');continue}
      if(line==='/new'){id=await h.sessions.create();console.log(id);continue}
      if(line==='/list'){console.log(h.sessions.ids());continue}
      if(line.startsWith('/use ')){const n=line.slice(5).trim();await h.sessions.snapshot(n);id=n;console.log(id);continue}
      if(line==='/status'){const s=await h.sessions.snapshot(id);console.log(JSON.stringify({phase:s.phase,pending:s.pending,checkpoints:s.checkpoints,messages:s.messages},null,2));continue}
      if(line.startsWith('/checkpoint ')){console.log(await h.sessions.checkpoint(id,line.slice(12)));continue}
      if(line==='/fork'||line.startsWith('/fork ')){id=await h.sessions.fork(id,line==='/fork'?undefined:Number(line.slice(6)));console.log(id);continue}
      if(line.startsWith('/resolve ')){await h.sessions.resolveUnknown(id,line.slice(9));continue}
      if(line.startsWith('/remember ')){const [tags,...words]=line.slice(10).split(' ');await h.memory.remember(id,tags.split(','),words.join(' '));continue}
      controller=new AbortController();let active=controller
      const text=await h.run(id,line==='/resume'?undefined:line,{signal:active.signal,skills:process.env.SKILLS?.split(',').filter(Boolean),onEvent:e=>{if(e.type==='text')stdout.write(e.text);if(e.type==='tool')console.log('\n[tool]',e.name,e.result??'')},approve:async exec=>{
        const answer=await rl.question(`\nApprove ${exec.call.name} ${JSON.stringify(exec.args)}? [y/N] `,{signal:exec.signal});return answer.trim().toLowerCase()==='y'?{allow:true}:{allow:false,reason:'user denied'}
      }});console.log('\n[committed]',text.length,'chars')
    }catch(e){console.error('\n',String(e),'Use /status and /resume or /resolve if needed.')}finally{controller=undefined}
  }
}finally{rl.close();await h.close()}
}
