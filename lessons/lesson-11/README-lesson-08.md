# MoliDSH 第八课：Service 与依赖注入

本课从第七课 zip 中的 `Context`、`Registry`、`Fiber`、三种插件类型及 Symbol init 钩子继续演化。保留原型继承、callback 身份、独立实例及父子归属，新增 `ServiceContainer`、`Service`、依赖声明和服务快照。此代码是独立教学框架，不是原版 Cordis 的替代品。

## 运行

Node.js >= 22.18：

```bash
npm run demo
npm test
npm install # 仅类型检查需要开发依赖
npm run check
```

Node.js 22.16 可使用 `node --experimental-strip-types demo.ts` 和 `node --experimental-strip-types --test test.ts`。实际验证环境 Node 22.16.0、TypeScript 5.8.3；25 项测试和严格类型检查通过。没有网络模型调用，不需要 GPU 或运行时依赖。

## 文件

- `types.ts`：插件形式、Inject、状态、Symbol init。
- `context.ts`：根 Proxy、子 Context、provide/get/inject、类型扩展。
- `registry.ts`：沿用第七课插件身份与 Fiber 创建机制。
- `fiber.ts`：依赖列表、运行时服务快照、资源跟踪。
- `reflect.ts`：服务注册表、ACTIVE 检查、串行 reconciliation、依赖级联停止与重启。
- `service.ts`：构造时自动提供服务的基类。
- `services.ts`：简化的 Mock LLM、Tools、AgentLoop，展示模块扩展。
- `demo.ts`：先装消费者、后装提供者；拔掉模型再换一个。
- `test.ts`：25 项运行测试；`type-experiments.ts`：编译期反例。

## 学习入口

```ts
import { Context } from './index.ts'
import { AgentLoop, ToolRuntime, model } from './services.ts'
const app = new Context()
const consumer = app.plugin(AgentLoop)
await app.flush()
console.log(consumer.state) // pending
app.plugin(ToolRuntime)
const provider = app.plugin(model, { name: 'A' })
await app.flush()
console.log(app.agentLoop.run('hello'))
await provider.dispose()
console.log(consumer.state) // pending
app.plugin(model, { name: 'B' })
await app.flush()
console.log(app.agentLoop.run('hello'))
await app.dispose()
```

## 语义与边界

- `ctx.plugin()` 返回非 Thenable Fiber；`await fiber.ready` 等待全局协调队列稳定并在该 Fiber FAILED 时抛错。PENDING 也算稳定，不代表一定 ACTIVE。`app.flush()` 等待当前可运行的工作全部结束，不等待永远缺失的依赖。
- 每个服务注册记录含名字、对象、提供者 Fiber 和递增 revision；只允许一个登记项。`getImpl` 仅公开 ACTIVE、未退休、未请求卸载的服务。`ctx.get` 是显式动态查找，不建立生命周期依赖。直接 `ctx.xxx` 使用本 Fiber 快照（显式注入和自提供服务），不向祖先回退，区别于原版。
- `provide` 返回请求撤销的同步函数；随后 `await app.flush()` 可确认协调完成。在 provider/consumer 清理前保留快照引用，先停止依赖者再关闭提供者本地资源。快照不是对象深拷贝，也不能撤销已被外部持有的引用。撤销单个服务时不停止提供者本身。旧撤销函数按 Impl 身份判断。
- 与原版不同，本课使用一个全局串行协调器，依赖变化通过扫描和 Impl 引用比较处理，而非每 Fiber 的 epoch/inertia。独立插件初始化不会并行，循环依赖只停在 pending，不检测/报出环。父插件 ACTIVE 后才加载子插件；重启时销毁旧子树，重新执行 setup 创建新子树。
- **禁止在 setup 或 cleanup 内 await `ctx.flush()`、`fiber.ready`、`fiber.dispose()` 或 `registry.delete()`**，否则会等待自身所在的协调队列而死锁。可在回调中声明子插件、注册或请求撤销服务；在应用入口等待稳定。异步 setup 必须最终结束；没有超时/取消、并发状态切换、自动重试 FAILED、配置 Schema、完整 Event Bus 或生产级故障隔离。清理异常记录到 `app.reflect.errors`，其余清理继续。`dispose` 最终移除实例，但不因清理错误拒绝；需检查 errors。
- `Context` 的类型扩展与已知服务的泛型参数只提供编译期帮助，不能证明 ACTIVE 或验证运行时对象。任意未声明服务可通过 `get` 查找为 unknown。原版根属性读取可以查看 LOADING 提供者，本课根读取和 get 都采用严格 ACTIVE 检查；原版 `has`/`set` trap、祖先快照继承、异步 effect、配置重启与可 await 的 Fiber Proxy 暂未实现。
- 不是安全沙箱。插件被视为可信代码；已启动的 Agent 请求也不会因为服务注销就自动取消。需要业务层 AbortSignal、排空请求等机制。

## 真实源码阅读

packages/cordis/src

重点：service.ts、reflect.ts、registry.ts、fiber.ts，以及 docs/04-service.md。第九课研究 Event Bus，第十课再实现每 Fiber 的异步状态切换。
