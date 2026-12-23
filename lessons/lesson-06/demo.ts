import { setup } from './fixture.ts'
const {builder,history,tools,budget}=setup()
const result=builder.build({history,tools,budget,scope:'demo',skillIds:['testing'],allowedTools:new Set(['read_file'])})
console.log('Context metrics:', JSON.stringify({...result,messages:undefined,tools:undefined},null,2))
console.log('Visible tools:',result.tools.map(t=>t.name))
console.log('Roles:',result.messages.map(m=>m.role).join(' -> '))
console.log('Last tool result:',result.messages.at(-1)?.content)
