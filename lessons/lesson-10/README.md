# MoliDSH Lesson 10 — Fiber 生命周期与异步状态机

在 Lesson 09 的代码上修改，不依赖真实模型或第三方运行时库。

## 运行

Node.js >=22.18：

```sh
npm run demo          # per-Fiber、连续配置更新、热插拔
npm run demo:di       # 第八课
npm run demo:events   # 第九课
npm test              # 61 项运行测试
npm install           # 可选，仅用于类型检查
npm run check
```

Node 22.16 可使用 `node --experimental-strip-types lifecycle-demo.ts` 和
`node --experimental-strip-types --test test.ts events-test.ts lifecycle-test.ts`。
验证环境：Node 22.16.0、TypeScript 5.8.3（本地已有 Node 类型定义）。

## 阅读顺序

1. `fiber.ts`：六种状态、局部 `inertia`、`kick`、`settle`、`update`、`restart`。
2. `reflect.ts`：服务表、期望 epoch、快照、独立协调、加载、卸载及依赖者排空。
3. `registry.ts` / `types.ts`：配置传递、同步 Standard Schema 校验、插件实例创建。
4. `lifecycle-demo.ts`：独立 logger 不被慢模型阻塞，A→B→C 合并更新，C→D 热重启。
5. `lifecycle-test.ts`：13 项新增测试；`test.ts` / `events-test.ts` 保留前两课 48 项回归测试。

## 使用语义

- `fiber.ready` 等待当前 Fiber 队列稳定；FAILED 时拒绝。依赖缺失时可能得到 PENDING，不表示最终 ACTIVE。`app.flush()` 等整个应用的当前任务稳定，不保证所有插件 ACTIVE。
- `fiber.update(config)` 修改期望配置并增加版本；`restart()` 使用现有配置增加版本。多个更新可合并，返回 Promise 等待本 Fiber 稳定，不保证每个中间配置都实际执行。配置对象按引用传递，调用方不要在提交后就地修改。update 接收 unknown，需运行时校验；`Config` 支持同步 Standard Schema 最小接口。
- `epoch` 是期望组合：配置版本 `|` 提供者 UID 与服务注册 revision；`appliedEpoch` 是本轮启动的组合。依赖缺失为 `__INACTIVE__`。每次注册服务分配新 revision，即使提供者 UID 未变也能区分新旧服务。
- `kick()` 只安排当前 Fiber 的任务；`dirty` 合并变化；`inertia` 未完成时不另开同一 Fiber 的任务。容器的 `schedule()` 广播唤醒，不等待所有插件。`flush()` 只用作外部同步屏障。
- Provider 下线时先停止暴露新服务，保留旧快照，等待仍持有旧 Impl 的消费者（包括 LOADING）和子插件清理，再清理自己的资源。消费者重新加载前清空旧快照。
- 原有一项 locator 回归测试新增 `await provider.ready`：没有声明依赖的插件不应假定先安装的模块已就绪。

## 限制与差异

不是完整 Cordis 或真实 DeepSeek Harness 的兼容替代品。上游 Cordis使用数字状态、提供者 UID epoch、`_setEpoch` / `_reload` / `_unload` 和 thenable Fiber；教学版使用字符串状态、服务 revision + 配置版本、dirty loop、显式 `.ready`，依赖快照只支持显式注入。根 dispose 是永久关闭（原版根 dispose 调 restart）。教学版保留第九课 typed events、单次 next 防护与同步 effect，串行清理本地资源；原版支持异步 effect 并并发等待清理。本实现没有完整作用域、事件事务、异步 Effect、请求排空、强制取消、配置深拷贝、复杂循环依赖诊断或生产级安全隔离。服务只对 ACTIVE 提供者开放；监听器仍在 setup 时注册，不保证等 ACTIVE 才被事件调用。初始化与清理必须最终 settle；不要在自己的 setup/cleanup 中 await 自己的 ready/dispose 或 app.flush，也不要等待必须依赖自己 ACTIVE 才能完成的工作。仅测试正常无环依赖及部分竞态，不证明任意用户回调不会死锁。清理异常会记录但不能保证外部资源实际释放；失败不无限自动重试同一 epoch，更新配置或 restart 可重试。

## 源码参考

- packages/cordis/src/fiber.ts
- packages/cordis/src/reflect.ts
- packages/cordis/src/registry.ts
- docs/03-fiber.md

## 实际测试结果

61/61 运行测试通过，严格类型检查及继承的 10 项编译期反例检查通过；三个 demo 已离线运行。没有联调真实 LLM 或与原版进行兼容性测试。

> 上述 TXT 为原课程离线运行记录（已统一项目命名）；以当前本地重新运行的 npm test 为准。
