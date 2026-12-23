import { createInterface } from 'node:readline'
let initialized=false
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const m=JSON.parse(line);let result:unknown
  if(m.method==='notifications/initialized'){initialized=true;continue}
  if(m.id===undefined)continue
  if(m.method==='initialize')result={protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'mini-demo',version:'1'}}
  else if(initialized&&m.method==='tools/list')result={tools:[{name:'echo',description:'Echo approved text',inputSchema:{type:'object',properties:{text:{type:'string',maxLength:200}},required:['text'],additionalProperties:false}}]}
  else if(initialized&&m.method==='tools/call'&&m.params.name==='echo')result={content:[{type:'text',text:'MCP echo: '+m.params.arguments.text}]}
  else {console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Not supported'}}));continue}
  console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result}))
}
