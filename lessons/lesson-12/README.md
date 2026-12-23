# MoliDSH — 第十二课毕业项目

基于第十一课 Mini Cordis（根目录保留原框架源码和 87 项回归测试），复用第三至六课的业务模块，集成 CLI、Web、Mock / Ollama / DeepSeek、JSONL、MCP stdio、审批、协作取消。教学实现，不是官方 Cordis、DeepSeek Harness 或 Pi 的兼容替代品。

## Quick start

推荐 Node.js >=22.18（支持直接运行可擦除 TypeScript）。没有第三方运行时依赖。

```bash
npm run demo       # 无模型，无网络；实际启动 MCP demo 子进程
npm run cli        # 交互输入 12 + 30 或 现在时间
npm run web        # http://127.0.0.1:3000
npm test          # 182 tests
npm install       # 仅用于安装 TypeScript / Node 类型开发依赖
npm run check
```

本次实际运行 Node 22.16.0 + `--experimental-strip-types`、TypeScript 5.8.3；`test-output.txt` 和 `demo-output.txt` 为本次真实运行记录。若使用 22.16，请直接执行 `node --experimental-strip-types harness/cli.ts` 等，或设置 `NODE_OPTIONS=--experimental-strip-types`（子进程继承规则可能不同；推荐升级）。

### CLI

`/new`, `/list`, `/use ID`, `/status`, `/checkpoint LABEL`, `/fork [SEQ]`, `/resolve NOTE`, `/resume`, `/remember TAG1,TAG2 TEXT`, `/quit`。Ctrl+C 取消当前请求（空闲时退出）。输入 `mcp hello`（需开启 MCP demo）会弹出审批；默认拒绝。

非交互命令（审批一律默认拒绝）：

```bash
ID=$(npm run --silent cli -- new)
npm run --silent cli -- ask "$ID" '12 + 30'
npm run --silent cli -- show "$ID"
```

`SESSION_ID` 指定交互 CLI 的起始会话。CLI 与 Web 不要同时使用同一个 DATA_DIR；项目假定单进程单写者，不提供跨进程锁。

### Web

```bash
MCP_DEMO=1 npm run web
```

浏览器打开 http://127.0.0.1:3000 。使用输入框发送 `12 + 30`，再发送 `mcp hello`，分别尝试拒绝/允许。可以新建会话、查看历史、建立 checkpoint、创建分支、取消流式请求、恢复模型轮次及手动保存记忆。浏览器以 fetch + SSE 读取增量，审批使用单独 POST。后端仅监听 127.0.0.1，使用本地 token/Host/Origin 校验；这是单用户本地演示，不是生产认证或安全沙箱。不要公开端口，不要部署到公网。

### Ollama / Qwen

```bash
ollama list
PROVIDER=ollama MODEL='qwen3:30b' BASE_URL=http://127.0.0.1:11434/v1 npm run cli
```

以 `ollama list` 显示的实际模型标签替换示例。模型必须支持 tools 和 OpenAI 兼容 SSE。可用 SSH 隧道访问自己的 Ubuntu Ollama 服务（在客户端运行）：

```bash
ssh -N -L 11434:127.0.0.1:11434 user@your-server
```

在另一个终端运行上述 npm 命令。不需要把 Ollama 暴露到公网。对于不支持 `reasoning_effort: none` 的模型/版本，调整 `createAdapter()` 的 extra 或选择非思考模型。实际模型上下文配置要大于等于 CONTEXT_WINDOW；默认 8192。模型端输出上限通过 max_tokens=1024 设置；可改 DEFAULT_BUDGET。预算为 UTF-8 字节启发式估计而非真实 tokenizer。

### DeepSeek

```bash
# 先在本地设置 DEEPSEEK_API_KEY，避免将密钥提交到 Git
PROVIDER=deepseek MODEL='你的实际模型ID' BASE_URL=https://api.deepseek.com npm run cli
```

使用 Chat Completions 非思考模式 `thinking: {type:'disabled'}`，因为教学版不保存 reasoning_content。选择支持该模式和 tools 的模型。API 可能计费。真实 Ollama 和 DeepSeek 未联调；通过注入 fetch 测试了 SSE HTTP 协议、工具分片、错误与取消。

### MCP

```bash
MCP_DEMO=1 npm run cli
# 输入：mcp hello
```

真正的本地 Node 子进程通过 stdio JSON-RPC 实现 `initialize` / `notifications/initialized` / `tools/list` / `tools/call`，固定支持 2025-06-18 版本、分页发现、text content、allowlist、审批、断开清理。名称 `demo__echo`。外部可信 server 可用宿主配置（JSON 示例）:

```json
{"command":"node","args":["/absolute/path/to/trusted-server.js"],"allowlist":["echo"]}
```

```bash
MCP_CONFIG=/path/to/mcp.json npm run cli
```

只运行信任的可执行文件；配置不能由模型或 Web 输入控制。子进程不继承 API key 等环境变量（仅 PATH/HOME）；仍拥有当前用户的系统权限，不是 OS sandbox。MCP 子集不支持 sampling、resources、prompts、动态工具列表通知、Streamable HTTP、任意协议版本、图像/资源内容、完整 JSON Schema。遇到不支持的 schema 拒绝注册。取消请求会关闭整个 transport 并等待子进程退出，可能影响同一连接的其他请求；需重启 MCP 插件/应用才能恢复，不能证明远端副作用撤销。真实第三方 MCP server 未测试。工具审批不等于对服务器启动的授权；服务器启动由操作者配置决定。

### 配置与数据

`PROVIDER=mock|ollama|deepseek`、`MODEL`、`BASE_URL`、`DEEPSEEK_API_KEY`、`DATA_DIR`（默认 `.molidsh`）、`CONTEXT_WINDOW`、`PORT`、`SESSION_ID`、`SKILLS=math`、`MCP_DEMO=1`、`MCP_CONFIG`。`createHarness({dataDir,model,budget,skills,mcp})` 可编程配置。

会话：`DATA_DIR/<uuid>.jsonl`。仅 append、seq、ts、fsync，重启 replay；checkpoint 是逻辑标记不是物理快照；fork 复制完成轮次前缀并记录父 ID。取消或崩溃时若有 pending tool，不自动执行或重放；先人工检查，`/resolve NOTE` 为该 pending call 追加 outcome unknown，再 `/resume`。有多个 pending call 时逐一处理。恢复模型阶段可能再次产生工具调用；不能保证 exactly-once。日志损坏或尾部撕裂时 fail closed，备份后人工修复；不自动删除数据。

Memory：`memory.jsonl.data` 中显式保存会话范围记忆；按标签匹配、预算内注入 user-role reference envelope，不自动提取、不是 vector database，分支新 ID 不自动继承记忆。Skill：受信任宿主注册、按请求选中；默认 `math`，不会授予工具权限。历史压缩为确定性摘录，不改原始日志；当前轮工具链保持完整、工具结果只截断模型视图。无模型总结或持久化 compaction event。

## Source reading order

| File | Responsibility |
|---|---|
| `harness/app.ts` | Host composition, typed services, AgentLoop, request scope, model selection, memory |
| `harness/session-store.ts` | Request loop under per-session mutex, commit and recovery |
| `harness/session-projection.ts` / `session-storage.ts` | Pure replay / durable writes |
| `harness/adapter.ts` / `sse.ts` | SSE -> text/tool-call; provider wire format |
| `harness/tool-runtime.ts` / `tool-schema.ts` | Validation, middleware, approval, cooperative deadline |
| `harness/tool-mcp.ts` / `mcp-stdio.ts` | Allowlisted registration / real JSON-RPC stdio |
| `harness/ce-context.ts` / `ce-history.ts` | Context budget and whole-turn compaction |
| `harness/ce-prompt.ts` / `ce-memory.ts` | Reviewed skills, ordered sections, scoped memory |
| `harness/cli.ts` / `web.ts` / `web.html` | CLI and HTTP SSE host |
| `context.ts` / `registry.ts` / `reflect.ts` / `fiber.ts` / `events.ts` / `resources.ts` | Lesson 11 kernel (unchanged) |

## Test coverage

87 kernel regressions + 82 reused module tests (15 adapter, 24 tool, 20 session, 23 context) + 13 integration tests = 182. Older standalone Agent loop tests in lessons 3, 4, 6 are replaced by integrated tests. The lesson 5 separate-process CLI test was adapted to the new CLI and DATA_DIR. Test cases include real local HTTP SSE + approval and stdio child, mocked upstream API, hot restart abort, same-session rejection and independent sessions, unknown tool recovery, noncooperative deadline joining, unadvertised tool rejection. No remote APIs, no browser automation in this verification.

## Limitations and design decisions

- Single user, trusted local plugins, no shell/file-write tools, no OS-level sandbox; never execute arbitrary commands supplied by the model. Demo local tools add/time plus explicit MCP. In-process plugins are trusted code and may bypass conventions.
- Session loop uses serial tool execution to keep replay/commit order; ToolRuntime retains opt-in bounded parallel batch API for independent safe tools. Not a full coding agent or multi-agent system.
- Provider plugin owns one active adapter (not the upstream Harness's multi-provider map); hot update changes service revision and restarts the AgentLoop. Existing sessions persist. Direct host calls to raw services outside the managed Agent run are host responsibility.
- `ctx.spawn` tracks Agent requests. Uncooperative promises can delay teardown indefinitely; timeout is cooperative, not a guaranteed wall-clock bound. No forced process isolation for arbitrary JS. Error after external side effects may be ambiguous; never assume an error proves no action occurred.
- Streaming is tentative until committed. Session storage uses a single process writer; no durable external tool idempotency, transactional outbox, cross-process lock or database-level exactly-once guarantees. Memory logs are simpler and not transactional with session logs.
- Context budgets are estimates; output limit and provider actual tokenizer may differ. Data can contain prompt injection; prompts, allowlists and approval help but do not constitute a complete security boundary. No encrypted session logs, retention/rotation, unbounded input protection everywhere or hardened network transport.
- Upstream API adapter supports text, single choice, tool calls, OpenAI compatible SSE `[DONE]`, non-thinking mode. No full multimodal/provider-specific reasoning support. The demo MCP server is trusted and tiny. Production use official MCP SDK and validated schema library.

## Source comparison

上游 DeepSeek Harness 源码阅读路径： `packages/agent-spine/src/index.ts`, `packages/agent-loop/src/index.ts`, `packages/llm/src/index.ts`, `packages/session/src/index.ts`, `packages/system-prompt/src/index.ts`, `packages/cordis/src/fiber.ts`.
Pi: https://github.com/earendil-works/pi — `packages/agent/src/agent-loop.ts`, `packages/coding-agent/src/core/agent-session.ts`, `packages/coding-agent/src/core/session-manager.ts`. Main branch inspected 2026-12-17; not pinned commit. Pi is extensible and has explicit session coordination, steer/follow-up queues, branching and compaction; the architectural contrast is not whether plugins exist but whether a generic DI/lifecycle kernel coordinates application modules.

> 上述 TXT 为原课程离线运行记录（已统一项目命名）；以当前本地重新运行的 npm test 为准。
