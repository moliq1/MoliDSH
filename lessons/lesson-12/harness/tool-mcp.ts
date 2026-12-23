import { assertSchema, isObject } from './tool-schema.ts'
import { fail, ok } from './tool-types.ts'
import type { ToolRuntime } from './tool-runtime.ts'
export interface RemoteTool { name: string; description?: string; inputSchema: unknown }
export interface McpPort {
  listTools(cursor?: string): Promise<{tools: RemoteTool[]; nextCursor?: string}>
  callTool(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{content: unknown[]; isError?: boolean; structuredContent?: unknown}>
}
// Port 由已经完成连接和初始化的 MCP Client 实现。不是 MCP transport 本身。
export async function installMcp(runtime: ToolRuntime, port: McpPort, prefix: string, allowlist: readonly string[]): Promise<() => void> {
  const selected = new Set(allowlist)
  const installed: (()=>void)[] = []
  const seen = new Set<string>()
  let cursor: string | undefined
  const cursors = new Set<string>()
  try {
    for (let page=0; page<64; page++) {
      const response = await port.listTools(cursor)
      for (const remote of response.tools) {
        if (!selected.has(remote.name)) continue
        if (seen.has(remote.name)) throw new Error('duplicate remote tool')
        seen.add(remote.name)
        const schema = remote.inputSchema
        assertSchema(schema)
        installed.push(runtime.register({
          name: `${prefix}__${remote.name}`,
          description: remote.description ?? remote.name,
          parameters: schema,
          requiresApproval: true,
          parallelSafe: false,
          async execute(args,exec) {
            const r = await port.callTool(remote.name,args,exec.signal)
            // 教学版只支持 text blocks，不把图片/资源悄悄当作空文本。
            if (!Array.isArray(r.content) || !r.content.every(b=>isObject(b) && b.type==='text' && typeof b.text==='string')) return fail('REMOTE_ERROR','仅支持 MCP text content')
            const text = r.content.map(b=>(b as {text:string}).text).join('\n')
            return r.isError ? fail('REMOTE_ERROR',text || 'MCP tool failed') : ok(text)
          }
        }))
      }
      cursor = response.nextCursor
      if (!cursor) {
        if ([...selected].some(n=>!seen.has(n))) throw new Error('allowlisted tool not found')
        return () => { for (const dispose of installed) dispose() }
      }
      if (cursors.has(cursor)) throw new Error('repeated MCP cursor')
      cursors.add(cursor)
    }
    throw new Error('MCP pagination limit exceeded')
  } catch (e) { for (const dispose of installed) dispose(); throw e }
}
