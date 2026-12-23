# MoliDSH Lesson 09 — Cordis Event Bus

第八课 Mini Cordis 的增量版本：保留 Context、Registry、Fiber、ServiceContainer 及 25 项 DI 回归测试，新增类型化事件总线与 23 项事件测试。无第三方运行时依赖。

## Run

Node >= 22.18:

```sh
npm run demo       # ToolRuntime + guard + trace + lifecycle
npm run demo:di    # 第八课的热插拔演示
npm test           # 48 tests
npm install        # 仅安装开发依赖
npm run check      # strict TS + @ts-expect-error
```

Node 22.16 可使用 `node --experimental-strip-types events-demo.ts` 和 `node --experimental-strip-types --test test.ts events-test.ts`。

## Files

- `events.ts`: 监听登记、dispatch、五种模式、类型表、诊断。
- `context.ts`: 共享 EventBus，Context API 的转发及插件身份。
- `fiber.ts`: 原有资源清理机制，新增 transition() 状态报告。
- `registry.ts`, `reflect.ts`: 插件与服务生命周期事件；延续第八课串行协调器。
- `tool-runtime.ts`: 独立的教学工具服务 `toolRuntime`，pre/execute/post 三段 waterfall。与旧 `tools` 服务区分，便于保留回归测试。
- `events-demo.ts`: 动态安装、卸载 guard，trace/audit 不需要修改工具服务。
- `events-test.ts`: 新增 23 项自动化测试。
- `test.ts`, `demo.ts`, `services.ts`: 第八课回归测试与示例。
- `type-experiments.ts`: 原 4 个与新增 6 个编译期反例。
- `README-lesson-08.md`: 上一课实现的详细说明。

## Semantics

`emit` 同步调用，忽略返回值；不等待 Promise，异步 rejection 收集到 `app.events.detachedErrors`，同步错误直接抛出并中断。`parallel` 使用 allSettled，等待所有监听器完成并聚合错误。`serial` 逐个 await 并短路；`bail` 同步短路，拒绝 thenable（已经开始的异步工作不会被撤销）。只有 undefined/null/false 表示继续。`waterfall` 保留同步或异步结果，每个监听器得到单次调用的 next，默认实现只收到业务参数；必须 return/await next 的结果，不能把 next 留到脱离当前调用的任务中使用。

`ctx.on` 把清理函数登记到当前 Fiber。手动 off 同步取消未来的注册，并可重复调用。一次 dispatch 使用监听器快照；已捕获的监听器仍可能执行，已经开始的异步工作不会因 off/dispose 被取消。完整卸载后未来 dispatch 不再调用该监听器。重复注册同一函数按注册记录而非函数引用注销。

事件类型通过 `declare module './events.ts'` 扩展 `Events` 和 `MiddlewareEvents`。`thisArg` 是触发时指定的对象，不是注册者 Context；普通函数可读取它，箭头函数不能改变词法 this。教学实现不强制 thisArg 对象的具体结构与 listener this 类型匹配。类型表不做运行时 payload 校验。

`internal/dispatch` 在业务事件分发前触发（不递归观察 internal/*），其中 waterfall 的原始参数包含默认实现。`internal/status`、`internal/plugin`、`internal/service` 用于观察教学协调器，事件签名和精确时序与原版不同。框架生命周期报告捕获同步异常避免破坏协调，但普通事件的同步异常仍向调用者传播。诊断日志不要直接记录敏感参数。

## Boundaries

- 仍使用第八课全局串行 reconcile；初始化/清理回调不能等待自身所在协调队列的 flush/ready/dispose。
- 无跨进程投递、事件持久化、自动取消 in-flight listeners、完整配置更新与 per-Fiber inertia。
- `waterfall` 的单次 next、同步 bail 检查和 detached error 收集是有意改进，不是原版行为的兼容复刻。
- 工具示例默认 allow，guard 是教学扩展，卸载后恢复默认行为；并非生产级授权。可信插件可以改写流程，真实系统需要独立的不可绕过的执行权限校验、参数校验等。
- Mock 工具无真实外部副作用，无 LLM/Ollama 请求。
- 基于 上游项目的源码阅读，没有运行完整真实 Cordis 兼容测试。
