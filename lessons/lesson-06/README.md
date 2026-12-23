# MoliDSH Lesson 06 — Context Engineering

第六课独立教学项目，非上游源码。Node.js 22.18+，运行时无第三方依赖。

```sh
npm run demo
npm run integration
npm test
npm install # 可选：安装 TypeScript 与 Node 类型定义
npm run check
```

在 Node 22.16 可使用 `node --experimental-strip-types demo.ts`、`node --experimental-strip-types integration.ts`、`node --experimental-strip-types --test test.ts`。本次实际验证环境为 Node 22.16.0、TypeScript 5.8.3（使用环境已有的 @types/node）；24 项测试通过。

## 阅读顺序

1. `types.ts`：Message、Request、预算与 Token 计数接口。
2. `prompt.ts`：可注册/注销的 Prompt Section、受信任的 Skills 注册表。
3. `history.ts`：按完整 user turn 分组，校验 tool-call/result ID，UTF-8 字节截断，确定性的抽取式压缩。
4. `memory.ts`：按调用者提供的可信 scope 与关键词标签检索 Memory；不自动写入。
5. `context.ts`：过滤工具、保护当前轮、计入工具 schema、加入有预算的 Memory、保留连续最近历史、压缩部分较早历史；最终检查预算。
6. `fixture.ts` / `demo.ts`：长历史 + 工具输出的独立示例。
7. `agent.ts` / `integration.ts`：模拟两轮模型调用，每轮重新组装 context；未经授权的工具即使被模型提出也不会实际执行。
8. `test.ts`：24 项测试。

## 预算策略

`inputLimit = window - outputReserve - safetyReserve`。默认 `estimate` 使用请求 JSON UTF-8 字节数除以 3 后向上取整再加 32 的教学代理值，不是 tokenizer，不保证实际 token 上限。计入 messages 和 tools。可注入同步的 `CountTokens`，实际部署用目标模型 tokenizer + chat template（或模型服务的精确计数接口，必要时将 build 改为异步）。输出预留必须在真实 adapter 的生成参数中落实；本例不发送网络请求。

优先保证可信 system prompt、显式选择的经审核 skills、授权工具清单及当前完整任务轮；工具正文可截断，但保留调用参数和 ID。必要内容放不下则抛出 BudgetError；不会悄悄截掉当前用户问题。之后按独立 memoryBudget 加入相关记忆，再尽可能保留连续的最近完整轮次。仅在需要丢弃历史时为摘要预留部分预算，并按 summaryBudget 保存部分被移除轮次的简短用户/最终助手文本和工具名称，不复制原始工具输出。摘要和记忆放在标记为不可信参考资料的 user 消息中，既不是系统指令，也不是新的用户请求。部分模型模板要求严格角色交替，接入时应改成其支持的参考资料表示法并重新计数。原始历史不变；抽取式摘要不保证语义完整或事实正确。

## 对接前几课

- 从第五课 `replay(...).messages` 取模型就绪的历史（最后为 user 或完整一批 tool results），传给 builder；checkpoint 不进入模型消息。每轮调用 builder，而不是覆盖原事件日志。
- 将结果的 `messages` 和 `tools` 传给第三课 adapter；增加对应的输出上限参数（不同模型 API 字段不同），确保 actual context length、tokenizer、chat template 与预算一致。
- 第四课 ToolRuntime 仍负责 JSON Schema 验证、审批、取消、资源范围与执行。`executeAuthorized` 只是最小的工具名门禁，不是完整权限系统。真实部署时从服务端身份/授权状态获得 scope、allowedTools、skillIds，不接受模型任意指定；对每次实际操作重新确认权限。
- 本例 Agent Loop 是独立内存模拟，尚未集成第四/五课完整的持久化、取消与审批系统。真正运行时应复用第五课的提交边界与锁。

## 验证范围与安全边界

没有真实 Ollama / DeepSeek 联调，也没有进行对抗模型的攻击成功率测量。标记和 JSON 序列化不能阻止模型误读数据；授权、参数校验、隔离、敏感信息脱敏、审计及用户审批须由代码执行。只向模型提供确有必要的经过筛选的内容，截断不是脱敏。Skills 是本地可信管理员显式注册的文本，不实现 SKILL.md 读取或第三方插件执行。Memory 是进程内、按 scope 隔离的关键词索引，不是持久数据库或向量搜索。摘要在每次构建时计算，不写回历史。日志分组与候选重计数是教学级算法，长历史需要索引、增量缓存及更高效的 token 计数。不要把此项目直接当作生产级防注入框架。

真实源码参考：
- packages/system-prompt/src/index.ts
- packages/agent-loop/src/index.ts
- packages/session/src/index.ts
- packages/llm/src/index.ts
