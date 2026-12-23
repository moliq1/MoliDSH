# MoliDSH

DeepSeek Harness 学习过程中的独立 TypeScript 教学实现。配合 [学习网站](https://moliq1.github.io/deepseek-harness/) 阅读；不是官方 DeepSeek Harness，也不是上游框架的复刻或兼容实现。

| 课程 | 内容 | 运行 |
| --- | --- | --- |
| [01](lessons/lesson-01/) | 架构与请求生命周期 | npm run demo、npm run trace |
| [02](lessons/lesson-02/) | 从零手写 Agent Loop | npm run v1 至 npm run v5、npm test |
| [03](lessons/lesson-03/) | LLM Adapter 与 Streaming | npm run demo、npm test |
| [04](lessons/lesson-04/) | Tool Calling 与 Tool Runtime | npm run demo、npm test |

| [05](lessons/lesson-05/) | Session 与 Event Sourcing | npm run demo、npm test |
| [06](lessons/lesson-06/) | Context Engineering | npm run demo、npm run integration、npm test |
| [07](lessons/lesson-07/) | Cordis Context 与 Plugin | npm run experiments、npm run demo、npm test |
| [08](lessons/lesson-08/) | Service 与依赖注入 | npm run demo、npm test |
| [09](lessons/lesson-09/) | Cordis Event Bus | npm run demo、npm test |
| [10](lessons/lesson-10/) | Fiber 生命周期 | npm run demo、npm test |
| [11](lessons/lesson-11/) | Effect、资源回收与取消 | npm run demo、npm test |
| [12](lessons/lesson-12/) | 综合 Agent Harness | npm run demo、npm run cli、npm run web、npm test |

进入相应课程目录，使用 Node.js >=22.18。离线示例无需 API Key；第 3–12 课可选安装开发依赖进行类型检查。真实 Ollama、DeepSeek 与 MCP 联调需要自行配置，请勿提交 API Key。各课程独立运行，有意保留教学简化和未实现能力。

[参考资料](docs/references.md)
