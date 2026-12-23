# MoliDSH 第四课：Tool Calling 与 Tool Runtime

Node.js >= 22.18；无需运行时依赖，无需 API Key。`npm run demo`、`npm test`。可选 `npm install && npm run check` 安装类型检查开发依赖。

阅读顺序：types.ts → schema.ts → middleware.ts → runtime.ts → tools.ts → mcp.ts → agent.ts → demo.ts → test.ts。

- schema.ts：教学 JSON Schema 子集；不支持 $ref、anyOf、oneOf、allOf、pattern 等。未知关键字拒绝注册。生产使用成熟的 JSON Schema 验证库，并明确版本与资源限制。
- middleware.ts：类型化洋葱链，每次调用独立游标，拒绝重复 next()。中间件属于可信程序代码，不是隔离边界。
- runtime.ts：注册表、参数解析和校验、pre/approval/execute/post、取消、批量执行。无效参数、未知工具不进入三阶段。需要审批但没有审批器则拒绝。审批器是注入的回调，不自带 UI。
- timeoutMs 默认 5000ms，覆盖 pre/approval/execute，不覆盖注册、参数解析、post、队列等待。Promise.race 只结束等待，AbortSignal 是协作式取消；不能中断同步阻塞、撤销副作用或保证远端已经停止。并发限制是未返回的逻辑调用数量，不是失控后台任务数量。post 可能在底层操作清理前运行。生产需独立 post 超时、隔离、审计和任务状态管理。
- runBatch 串行为默认；并行只允许显式 parallelSafe 且不需审批的工具。返回顺序等于输入顺序。不是全局并发控制、任务依赖调度或事务。
- mcp.ts：适配已经连接的 MCP client；显式 allowlist、前缀、分页、失败回滚、默认审批、text content。只处理工具，不处理资源、提示词、structuredContent、通知、连接初始化、鉴权等。demo 使用 Mock MCP Port，不连接真实服务。卸载只注销工具，连接由调用者关闭。安装期间不应并发向模型暴露未完成的工具清单。
- agent.ts：与第三课 LlmAdapter 结构兼容，演示将 ToolResult 转为 role: tool 并保留 call ID。不是完整会话恢复实现。

## 可选：真实 MCP SDK v2 接入示例（未实际联调）

参见 https://ts.sdk.modelcontextprotocol.io/v2/get-started/first-client 和 https://ts.sdk.modelcontextprotocol.io/v2/clients/calling 。安装 `npm install @modelcontextprotocol/client`，准备自己信任的本地 MCP server。示例使用已配置的 server 路径，不自动下载或执行第三方包。把以下代码保存成 `live.ts`，按实际服务调整工具名与参数。仅支持本课 schema 子集；复杂 schema 需替换 validator。

```ts
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { createInterface } from 'node:readline/promises'
import { ToolRuntime } from './runtime.ts'
import { installMcp } from './mcp.ts'
import type { McpPort } from './mcp.ts'
const server = process.argv[2]
if (!server) throw new Error('Usage: node live.ts /path/to/trusted-server.js')
const client = new Client({name:'lesson04',version:'1.0.0'})
const transport = new StdioClientTransport({command:'node',args:[server]})
const rl = createInterface({input:process.stdin,output:process.stdout})
const runtime = new ToolRuntime(async exec => {
  const response = await rl.question(`Allow ${exec.call.name} ${JSON.stringify(exec.args)}? [y/N] `, {signal:exec.signal})
  return response === 'y' ? {allow:true} : {allow:false,reason:'User denied'}
})
let off: (()=>void)|undefined
try {
  await client.connect(transport)
  const port: McpPort = {
    async listTools(cursor) { return await client.listTools(cursor ? {cursor} : undefined) },
    async callTool(name,args,signal) { return await client.callTool({name,arguments:args},{signal}) }
  }
  off = await installMcp(runtime,port,'local',['echo'])
  console.log(await runtime.execute({id:'1',name:'local__echo',arguments:'{"text":"你好"}'},{timeoutMs:30000}))
} finally { off?.(); rl.close(); await client.close() }
```

真实服务的 schema、协议版本和 SDK 版本可能不同。SDK v1 与 v2 的导入路径和 callTool 参数签名不同，勿混用。

## 第三课接入

可把第四课 `types.ts`（工具类型）重命名为 `tool-types.ts` 并同步修改第四课工具模块的 import，放入第三课目录以避免 `types.ts` 冲突；或者保留两个目录，通过相对路径 import `runAgent`、`ToolRuntime` 和 `installLocal`。传入第三课 `OpenAICompatibleAdapter` 即可。运行真实模型仍需自己的 Ollama / DeepSeek 配置。课程离线测试不调用网络。

## 测试范围

Node.js 22.16.0 加 `--experimental-strip-types` 运行 demo 与 25 项 Node test，TypeScript 5.8.3 严格检查。真实 MCP SDK / 服务未联调。
