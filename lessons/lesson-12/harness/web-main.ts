import {createHarness,envConfig} from './app.ts'
import {startWeb} from './web.ts'
const h=await createHarness(envConfig())
try {const web=await startWeb(h,Number(process.env.PORT??3000));console.log('MoliDSH '+web.url);let closing=false;const stop=()=>{if(!closing){closing=true;void h.close().catch(e=>{console.error(e);process.exitCode=1})}};process.once('SIGINT',stop);process.once('SIGTERM',stop)}catch(e){await h.close();throw e}
