# MoliDSH 第二课：从 Agent Loop 到 Mini Harness

Node.js >=22.18，零第三方依赖。无需 API Key。

运行 `node v1.ts`、`node v2.ts`、`node v3.ts`、`node v4.ts`、`node v5/main.ts`；测试 `node v5/test.ts`。
Node 22.16 可用 `node --experimental-strip-types <文件>`。

V3、V4 为独立的聚焦实验（V3 暂不执行工具，V4 用布尔变量表示结果已就绪）；V5 合并完整的会话、工具与流式循环。Mock 不是实际 LLM。V5 用手动构造函数注入，不实现 Cordis 的自动生命周期、事件总线、SSE、权限校验等。
