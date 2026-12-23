# MoliDSH 第三课：LLM Adapter 与 Streaming

Node.js 22.18+，运行时无第三方依赖。

```sh
npm run demo
npm test
# 可选 TypeScript 类型检查：
npm install
npm run check
```

## Ollama 实战

```sh
ollama list
MODEL='qwen3:30b' npm run ollama -- '请调用 get_time 查询真实 UTC 时间，再告诉我。'
MODEL='qwen3:30b' npm run ollama -- '请使用 add 工具计算 12+30。'
```
将示例模型名替换为 `ollama list` 的实际标签。默认 BASE_URL=http://127.0.0.1:11434/v1，使用 OpenAI 兼容 SSE，而非原生 /api/chat NDJSON。若模型运行在远程 Ubuntu，可用 `ssh -N -L 11434:127.0.0.1:11434 user@server`，在本地运行上述命令。避免直接暴露无认证的 Ollama 端口。

可选 DeepSeek 非思考模式：`PROVIDER=deepseek MODEL=<实际模型名> API_KEY=... node main.ts`。不提交 API key。TIMEOUT_MS 默认 180000，可调整。Ollama 默认请求 reasoning_effort=none（取决于模型和版本的支持情况）。

## 阅读顺序
- types.ts：MoliDSH 风格的接口
- sse.ts：UTF-8 解码、行与事件边界、reader 清理
- adapter.ts：请求转换、SSE -> StreamChunk、多工具拼接
- fixture.ts / demo.ts：完全离线的字节分片演示
- agent.ts：最小 Agent Loop，工具参数校验、消息回传
- main.ts：实际调用入口
- test.ts：17 个 node:test 测试，含注入 mock fetch 的两轮完整闭环

验证：Node 22.16.0 使用 --experimental-strip-types 实际执行 demo 和 17 项测试全部通过；tsc 5.8.3 严格模式检查通过（使用环境中已有 Node 类型）。尚未连接真实 Ollama 或 DeepSeek。仅支持单 choice、OpenAI Chat Completions 的文本和函数工具调用，要求 [DONE]；没有保留 reasoning_content、重试、认证代理、并发隔离、完整 Schema 校验或生产级资源上限。AbortSignal 能传入 fetch，并在工具之间检查取消，但不能自动中止任意已开始的工具函数。Session 直接保存 messages，非持久化；出错时可能留下不完整历史，真实应用需要事务式会话管理。若模型不支持工具或拒绝调用，先检查模型 capabilities、版本和提示词。
