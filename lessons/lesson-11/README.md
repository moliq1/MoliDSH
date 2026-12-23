# MoliDSH Lesson 11 — Effect / ResourceScope / Cancellation

在第十课真实教学项目上增量修改。无需 API Key、GPU 或第三方运行依赖。Node.js >= 22.18；本次实际运行 Node 22.16.0 + --experimental-strip-types，TypeScript 5.8.3。

```sh
npm run demo             # 迟到资源、长期任务、LIFO、超时
npm run demo:lifecycle   # 第十课状态机
npm run demo:events      # 第九课 Event Bus
npm run demo:di          # 第八课 DI
npm test                # 61 原有 + 26 新测试
npm install
npm run check
```

## 阅读路线

- `resources.ts`：DisposableList、ResourceScope、Thenable Disposable、spawn、deadline、withTimeout。
- `fiber.ts`：每次激活新建 scope，kick 检测过期期望状态并 abort；旧的 scope.release 负责回收。
- `context.ts`：ctx.signal、ctx.effect、ctx.spawn；`reflect.ts`：加载前后检查、waitReady 激活屏障、依赖者优先清理、聚合初始化/回滚错误。
- `events.ts`：手动 off 走同一个资源句柄，保留同步注销行为；原有 dispatch snapshot 语义不变。
- `resources-demo.ts` / `resources-test.ts`：可控 Promise 竞态与离线演示。`test-output.txt`、`demo-output.txt` 为实际运行记录。

## API

```ts
const handle = ctx.effect(async signal => {
  signal.throwIfAborted()
  const resource = await acquire(signal)
  return () => resource.close()
}, 'connection')
await handle.ready  // 获取完成；不释放
const off = await handle // 返回非 thenable 清理函数；不释放
await off()         // 释放；重复调用共享同一 Promise
// 也可直接 await handle()，即使获取尚未完成也会等待并释放
```

`acquire` 是示意函数，见 resources-demo.ts 的可运行 mock。setup 返回 void/null 或 cleanup（可异步）；同步 setup 立即执行，异步 setup 的失败通过 ready 和激活屏障传播。加载中未显式 await 的 effect 也会阻止 ACTIVE，失败触发回滚。ACTIVE 后动态注册的异步 effect 失败记录到 reflect.errors，不默认重启。手动清理失败由 handle() 拒绝，最终 scope.release 聚合。内部诊断回调的错误被隔离。`ctx.spawn` 用于长期运行任务，不阻塞激活屏障；返回 { done, dispose, signal }，卸载时 abort + join；手动 dispose 只取消该任务。task 失败记录到 reflect.errors，匹配 signal.reason 或 Error.cause 的取消不记为普通失败。

`deadline(ms, parent?)` 返回 `{signal, close}`；必须在 finally 调用 close。`withTimeout` 在截止时间发出取消信号，并等待任务真正结束；不是硬超时、不能强制停止不合作任务。普通计算/请求可以用它；拥有资源的获取必须保留迟到的 cleanup，不能用 race 或丢弃迟到结果。Node 定时器可能以 AbortError 拒绝（cause 为 TimeoutError）。

## 资源释放策略与边界

1. 每次激活新建 scope / AbortController。失效时先通知取消，关闭新资源注册入口；消费者仍可通过旧 snapshot 访问提供者对象做清理。真正关闭提供者资源应写在 cleanup 中，而非提前关闭的 abort 监听器里。
2. 依赖者、子插件清理完成后，再执行提供者本地资源严格逆序逐个 await。各 cleanup 出错也继续，最后 AggregateError；手动提前注销可改变顺序。已经开始的手动异步 cleanup 仍被 release 等待。
3. 同一 effect 内若获取多个资源后抛错而未返回 cleanup，框架不能凭空知道怎样释放；应分开登记或局部 try/finally。绝不在 cleanup 内 await 自己的 dispose/release，也不在 setup 内等待自身 ready/全局 flush。依赖循环与不合作任务仍可阻塞卸载。没有自动 kill、自动重试、资源泄漏证明或生产级隔离。
4. 旧 Context 对象仍被复用（第十课设计），非托管的旧异步回调若忽略取消可能错误访问新激活。应捕获本轮 signal，使用 spawn 管理长期任务、在 await 后检查 signal，不将 detached task 当作框架托管。注销事件不取消已经捕获的 dispatch snapshot。诊断数组无容量上限，生产需有界日志；外部持有清理句柄也可能保留作用域引用。
5. 上游 Cordis 源码使用 DisposableList + effect，异步 effect rejection 记录日志，_unload 通过 Promise.all 并发清理；本课的激活屏障、共享 disposal Promise、严格 LIFO、每激活取消与 spawn 属于教学扩展，不是原版兼容承诺。服务表、插件树仍沿用第十课的单独登记及依赖者优先清理，非逐行为复刻。仅离线 Mock 验证，无真实 MCP/LLM 联调。

## 源码对照

- packages/cordis/src/fiber.ts
- packages/cordis/src/utils.ts
- packages/cordis/src/reflect.ts
- packages/cordis/src/events.ts

> 上述 TXT 为原课程离线运行记录（已统一项目命名）；以当前本地重新运行的 npm test 为准。
