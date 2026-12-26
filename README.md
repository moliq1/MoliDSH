# MoliDSH

[进入 LobsterAI 六课实战源码](LobsterAI/) · [阅读配套文章](https://moliq1.github.io/lobsterai-practice/)

DeepSeek Harness 学习过程中的独立 TypeScript 教学实现。配合 [学习网站](https://moliq1.github.io/deepseek-harness/) 阅读；不是官方 DeepSeek Harness，也不是上游框架的复刻或兼容实现。

| 源码 | 文章 | 运行 |
| --- | --- | --- |
| [01](lessons/lesson-01/) | [架构与请求生命周期](https://moliq1.github.io/notes/harness-01/) | npm run demo、npm run trace |
| [02](lessons/lesson-02/) | [从零手写 Agent Loop](https://moliq1.github.io/notes/harness-02/) | npm run v1 至 npm run v5、npm test |
| [03](lessons/lesson-03/) | [LLM Adapter 与 Streaming](https://moliq1.github.io/notes/harness-03/) | npm run demo、npm test |
| [04](lessons/lesson-04/) | [Tool Calling 与 Tool Runtime](https://moliq1.github.io/notes/harness-04/) | npm run demo、npm test |
| [05](lessons/lesson-05/) | [Session 与 Event Sourcing](https://moliq1.github.io/notes/harness-05/) | npm run demo、npm test |
| [06](lessons/lesson-06/) | [Context Engineering](https://moliq1.github.io/notes/harness-06/) | npm run demo、npm run integration、npm test |
| [07](lessons/lesson-07/) | [Cordis Context 与 Plugin](https://moliq1.github.io/notes/harness-07/) | npm run experiments、npm run demo、npm test |
| [08](lessons/lesson-08/) | [Service 与依赖注入](https://moliq1.github.io/notes/harness-08/) | npm run demo、npm test |
| [09](lessons/lesson-09/) | [Cordis Event Bus](https://moliq1.github.io/notes/harness-09/) | npm run demo、npm test |
| [10](lessons/lesson-10/) | [Fiber 生命周期](https://moliq1.github.io/notes/harness-10/) | npm run demo、npm test |
| [11](lessons/lesson-11/) | [Effect、资源回收与取消](https://moliq1.github.io/notes/harness-11/) | npm run demo、npm test |
| [12](lessons/lesson-12/) | [综合 Agent Harness](https://moliq1.github.io/notes/harness-12/) | npm run demo、npm run cli、npm run web、npm test |

进入相应课程目录，使用 Node.js >=22.18。离线示例无需 API Key；第 3–12 课可选安装开发依赖进行类型检查。真实 Ollama、DeepSeek 与 MCP 联调需要自行配置，请勿提交 API Key。各课程独立运行，有意保留教学简化和未实现能力。

## 运行单课

从仓库根目录进入对应课程。每课自带 package.json，命令在该课目录内运行。

```sh
cd lessons/lesson-01
npm run demo
npm run trace
```

第 1 课用 `mini-agent.ts` 和 `trace.mjs` 观察两轮模型调用。文章中的 `apps/` 和 `packages/` 表示参考架构的模块边界。第 12 课把对应能力组装为可运行的应用。

| 要跟踪的行为 | 第 12 课入口 |
| --- | --- |
| 终端与浏览器请求 | [cli.ts](lessons/lesson-12/harness/cli.ts)、[web.ts](lessons/lesson-12/harness/web.ts) |
| 插件组装和请求循环 | [app.ts](lessons/lesson-12/harness/app.ts) |
| 网络分片和模型适配 | [sse.ts](lessons/lesson-12/harness/sse.ts)、[adapter.ts](lessons/lesson-12/harness/adapter.ts) |
| 工具校验、审批与调用 | [tool-runtime.ts](lessons/lesson-12/harness/tool-runtime.ts)、[mcp-stdio.ts](lessons/lesson-12/harness/mcp-stdio.ts) |
| 会话恢复与上下文预算 | [session-store.ts](lessons/lesson-12/harness/session-store.ts)、[ce-context.ts](lessons/lesson-12/harness/ce-context.ts) |
| 插件生命周期和取消 | [fiber.ts](lessons/lesson-12/fiber.ts)、[resources.ts](lessons/lesson-12/resources.ts) |

[参考资料](docs/references.md)
