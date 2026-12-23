# MoliDSH 第七课 — Mini Cordis: Context & Plugin

这是独立教学实现，不是原仓库的替换补丁。Node.js >= 22.18，无运行时第三方依赖。

```bash
npm run experiments  # Object.create / Proxy / receiver
npm run demo         # 三种插件、同一 Runtime、多实例、插件树
npm test             # 21 项自动化测试
npm install          # 仅开发依赖
npm run check        # strict TypeScript 类型检查，含 @ts-expect-error 反例
```

Node 22.16 可直接用 `node --experimental-strip-types experiments.ts`、`node --experimental-strip-types demo.ts`、`node --experimental-strip-types --test test.ts`。

## 阅读顺序

1. experiments.ts：原型、共享对象、getter 的 receiver。
2. types.ts：三种插件、Cleanup、Symbol init。
3. context.ts：根 Proxy、extend、插件方法委托、模块扩展。
4. registry.ts：函数身份与 Runtime、每次挂载新 Fiber。
5. fiber.ts：异步 setup、ready、资源记录、递归卸载与异常隔离。
6. demo.ts / test.ts：可观察行为。type-experiments.ts：编译期反例。

## 使用

```ts
import { Context } from './index.ts'
const app = new Context()
const fiber = app.plugin({ name: 'hello', apply(ctx) {
  console.log(ctx.pluginName, ctx.fiber.uid)
  ctx.effect(() => () => console.log('cleanup'))
}})
await fiber.ready
await fiber.dispose()
await app.dispose()
```

`ctx.plugin` 立即返回实例，setup 在 microtask 中启动。`.ready` 是当前实例的初始化 Promise，不等待所有未显式等待的后代。`ctx.effect` 同步注册、支持异步清理；插件的 setup 可异步返回清理函数。父节点先等待子节点清理，然后按本地注册逆序清理。`registry.delete` 卸载调用时登记的所有同身份实例。根 Context dispose 后不能重新使用。

## 与上游实现的差异

- 原版 `Context` root Proxy 查找服务，教学 Proxy 只提供虚拟属性 `pluginName` 用于演示 receiver。
- 原版通过 `Inject`、服务快照和 epoch 实现依赖到齐自动启动、重启；本课不实现 DI、服务提供、Event Bus、热重启、配置 Schema。
- 原版返回可 await 的 Fiber Proxy；本课显式使用 `.ready`，返回非 thenable Fiber。
- 仅识别普通 ES 原生 class（不支持转译/绑定构造器）；class 可选 `[init]()`，对象 apply 不绑定对象 this，和原版调用风格相同。
- 原版父子挂载以 effect 归属，逆序取出清理函数但异步清理并发；本课 children Set 单独记录且先子后父、各清理串行。原版状态包括 UNLOADING 等，教学状态为小型状态机。
- 本课假设插件是可信代码；原型和共享对象并非安全沙箱。请勿手动修改内部 Runtime/Fiber/children。不得在 setup/cleanup 中等待自身或祖先的 dispose；未结束的 setup 会阻塞卸载，无强制取消/超时。手动 off 幂等，但仍留在清理列表直到卸载。
- 无真实模型、无真实 Cordis 对照运行；测试验证教学实现自身的契约。Node 22.16 + TS 5.8.3 实测。

## 原版源码

- packages/cordis/src/context.ts
- packages/cordis/src/registry.ts
- packages/cordis/src/reflect.ts
- packages/cordis/src/fiber.ts
- docs/02-context.md
