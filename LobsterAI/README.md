# LobsterAI 源码实战

[学习网站专题](https://moliq1.github.io/lobsterai-practice/) · [上游项目](https://github.com/netease-youdao/lobsterai) · [返回 MoliDSH](../README.md)

使用 Node.js 22 或更高版本。在仓库根目录运行全部六课，或进入各课目录运行单个脚本。

```bash
node LobsterAI/test.mjs
```

| 课程 | 可运行源码 | 文章 |
| --- | --- | --- |
| [01 · DSH 嵌入与 Cordis Bundle](lesson-01/) | [mini-bundle.mjs](lesson-01/mini-bundle.mjs) | [阅读全文](https://moliq1.github.io/notes/lobsterai-02/) |
| [02 · Model Bridge 与 Host Tools](lesson-02/) | [mini-model-bridge.mjs](lesson-02/mini-model-bridge.mjs)、[mini-host-tools.mjs](lesson-02/mini-host-tools.mjs) | [阅读全文](https://moliq1.github.io/notes/lobsterai-04/) |
| [03 · Tool Disclosure 与 Approval Guard](lesson-03/) | [mini-tool-governance.mjs](lesson-03/mini-tool-governance.mjs) | [阅读全文](https://moliq1.github.io/notes/lobsterai-05/) |
| [04 · Multi-Agent 与 Persona Scope](lesson-04/) | [mini-multi-agent.mjs](lesson-04/mini-multi-agent.mjs) | [阅读全文](https://moliq1.github.io/notes/lobsterai-06/) |
| [05 · Memory、Session、Compaction](lesson-05/) | [mini-session-memory.mjs](lesson-05/mini-session-memory.mjs) | [阅读全文](https://moliq1.github.io/notes/lobsterai-07/) |
| [06 · Scheduler、IM 与 Remote Control](lesson-06/) | [mini-always-on.mjs](lesson-06/mini-always-on.mjs) | [阅读全文](https://moliq1.github.io/notes/lobsterai-08/) |

第一课将原文中的插件和配置补齐成离线教学示例。第二至第六课的六份入口脚本取自对应文章，每课 README 给出运行方法和扩展练习。基础课程仍在 [lessons](../lessons/)。

所有示例均使用 Node.js 内置模块，不调用真实模型、行情服务或聊天平台。第二课需要本机回环端口，第五、六课在系统临时目录写入实验数据并在结束时清理。脚本中的权限、存储和重试逻辑只用于理解机制。
