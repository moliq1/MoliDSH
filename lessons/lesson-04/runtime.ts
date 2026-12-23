import { assertSchema, isObject, validate } from './schema.ts'
import { compose } from './middleware.ts'
import type { Middleware } from './middleware.ts'
import { fail, ok } from './types.ts'
import type { Decision, Execution, ToolCall, ToolDefinition, ToolResult, ToolSchema } from './types.ts'

export interface RunOptions { sessionId?: string; signal?: AbortSignal; timeoutMs?: number }
export type Approver = (exec: Execution) => Decision | Promise<Decision>
export type PostContext = { exec: Execution; result: ToolResult }
export interface BatchOptions extends RunOptions { mode?: 'serial' | 'parallel'; concurrency?: number }
const abortResult = (signal: AbortSignal) => signal.reason instanceof DeadlineError ? fail('TIMEOUT','工具调用超时，实际副作用可能仍在进行') : fail('CANCELLED','工具调用已取消')
class DeadlineError extends Error {}
function frozen<T>(v: T): T {
  if (v && typeof v === 'object') { for (const x of Object.values(v)) frozen(x); Object.freeze(v) }
  return v
}
// 单次调用的 deadline：包含 pre、approval、execute；post 不在此预算内。
async function withDeadline<T>(parent: AbortSignal | undefined, ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const c = new AbortController()
  const forward = () => c.abort(parent?.reason)
  if (parent?.aborted) forward(); else parent?.addEventListener('abort',forward,{once:true})
  let timer: ReturnType<typeof setTimeout> | undefined
  let listener: (() => void) | undefined
  try {
    c.signal.throwIfAborted()
    const stopped = new Promise<never>((_,reject) => {
      listener = () => reject(c.signal.reason)
      c.signal.addEventListener('abort',listener,{once:true})
      timer = setTimeout(() => c.abort(new DeadlineError('deadline exceeded')),ms)
    })
    return await Promise.race([stopped, Promise.resolve().then(() => fn(c.signal))])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    if (listener) c.signal.removeEventListener('abort',listener)
    parent?.removeEventListener('abort',forward)
  }
}

export class ToolRuntime {
  private registry = new Map<string, ToolDefinition>()
  private pre: Middleware<Execution,Decision>[] = []
  private middle: Middleware<Execution,ToolResult>[] = []
  private post: Middleware<PostContext,ToolResult>[] = []
  private approver?: Approver
  constructor(approver?: Approver) { this.approver = approver }

  register(tool: ToolDefinition): () => void {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(tool.name)) throw new Error('invalid tool name')
    if (this.registry.has(tool.name)) throw new Error(`duplicate tool: ${tool.name}`)
    assertSchema(tool.parameters)
    if (tool.parameters.type !== 'object') throw new Error('root schema must be object')
    const saved = Object.freeze({...tool, parameters: frozen(structuredClone(tool.parameters))})
    this.registry.set(saved.name,saved)
    // 身份检查：旧 disposer 不会误删后来注册的同名工具。
    return () => { if (this.registry.get(saved.name) === saved) this.registry.delete(saved.name) }
  }
  list(): ToolSchema[] {
    return [...this.registry.values()].map(({name,description,parameters}) => ({name,description,parameters:structuredClone(parameters)}))
  }
  private add<C,R>(hooks: Middleware<C,R>[], fn: Middleware<C,R>) {
    // 包装使同一个函数重复注册时可以分别注销。
    const entry: Middleware<C,R> = (ctx,next) => fn(ctx,next)
    hooks.push(entry)
    return () => { const i = hooks.indexOf(entry); if (i >= 0) hooks.splice(i,1) }
  }
  onPre(fn: Middleware<Execution,Decision>) { return this.add(this.pre,fn) }
  onExecute(fn: Middleware<Execution,ToolResult>) { return this.add(this.middle,fn) }
  onPost(fn: Middleware<PostContext,ToolResult>) { return this.add(this.post,fn) }

  async execute(call: ToolCall, options: RunOptions = {}): Promise<ToolResult> {
    call = Object.freeze({...call})
    if (options.signal?.aborted) return fail('CANCELLED','工具调用已取消')
    const tool = this.registry.get(call.name)
    if (!tool) return fail('UNKNOWN_TOOL',`未知工具: ${call.name}`)
    let args: unknown
    try { args = JSON.parse(call.arguments) } catch { return fail('INVALID_ARGUMENTS','参数不是合法 JSON') }
    if (!isObject(args)) return fail('INVALID_ARGUMENTS','参数必须为 JSON object')
    const errors = validate(tool.parameters,args)
    if (errors.length) return fail('INVALID_ARGUMENTS',errors.join('; '))
    const ms = options.timeoutMs ?? 5000
    if (!Number.isFinite(ms) || ms <= 0 || ms > 2147483647) throw new RangeError('invalid timeoutMs')
    // 快照避免在异步审批时改变本次中间件列表。
    const pre = [...this.pre], middle = [...this.middle], post = [...this.post]
    const parsed = frozen(args)
    let exec: Execution | undefined
    let result: ToolResult
    try {
      result = await withDeadline(options.signal,ms,async signal => {
        exec = Object.freeze({call,args:parsed,sessionId:options.sessionId,signal})
        const decision = await compose(pre,exec,() => ({allow:true} as Decision))
        signal.throwIfAborted()
        if (!decision.allow) return fail('DENIED',decision.reason)
        if (tool.requiresApproval) {
          const answer = this.approver ? await this.approver(exec) : {allow:false,reason:'需要审批但未配置审批器'}
          signal.throwIfAborted()
          if (!answer.allow) return fail('DENIED',answer.reason)
        }
        const current = exec
        return compose(middle,current,async () => {
          signal.throwIfAborted()
          if (this.registry.get(call.name) !== tool) return fail('UNKNOWN_TOOL','工具在执行前已注销或替换')
          try {
            const value = await tool.execute(parsed,current)
            signal.throwIfAborted()
            return typeof value === 'string' ? ok(value) : value
          } catch (e) {
            if (signal.aborted) return abortResult(signal)
            return fail('TOOL_ERROR',String(e))
          }
        })
      })
    } catch (e) {
      result = e instanceof DeadlineError ? fail('TIMEOUT','工具调用超时，实际副作用可能仍在进行') : options.signal?.aborted ? fail('CANCELLED','工具调用已取消') : fail('MIDDLEWARE_ERROR',String(e))
    }
    // 已通过参数校验且开始 pipeline 的调用，即使拒绝/超时也会进入 post。
    if (exec) {
      try {
        const updated = await compose(post,{exec,result},() => result)
        // 后处理不能把失败伪装成成功。
        if (!result.isError || updated.isError) result = updated
      } catch (e) {
        if (!result.isError) result = fail('MIDDLEWARE_ERROR',`后处理失败（工具可能已经执行）: ${String(e)}`)
      }
    }
    return result
  }

  async runBatch(calls: readonly ToolCall[], options: BatchOptions = {}): Promise<ToolResult[]> {
    if (new Set(calls.map(c=>c.id)).size !== calls.length) throw new Error('duplicate call id')
    if (options.mode !== 'parallel') {
      const results: ToolResult[] = []
      for (const call of calls) results.push(await this.execute(call,options))
      return results
    }
    const cap = options.concurrency ?? 2
    if (!Number.isInteger(cap) || cap < 1) throw new Error('invalid concurrency')
    // 先检查整批；默认不允许未知、有副作用或需要审批的工具并行。
    const expected = calls.map(c => this.registry.get(c.name))
    if (expected.some(t => !t?.parallelSafe || t.requiresApproval)) throw new Error('parallel batch requires explicitly parallel-safe, non-approval tools')
    const results: ToolResult[] = []
    let cursor = 0
    await Promise.all(Array.from({length:Math.min(cap,calls.length)},async () => {
      while (cursor < calls.length) {
        const i = cursor++
        // 等待 worker 时若工具被替换，不运行新的未知实现。
        results[i] = this.registry.get(calls[i].name) === expected[i] ? await this.execute(calls[i],options) : fail('UNKNOWN_TOOL','工具已替换')
      }
    }))
    return results
  }
}
