# MoliDSH 第五课：Session & Event Sourcing

独立的 TypeScript 教学工程，不依赖第三方运行时包。Node.js >=22.18；22.16 可使用 `node --experimental-strip-types`。先阅读 types.ts → projection.ts → storage.ts → store.ts → demo.ts → test.ts。

```sh
npm run demo
npm test
npm install # 仅用于可选类型检查
npm run check
```

## 跨进程持久化实验

每次命令均启动新的 Node 进程。默认 ./sessions，或通过 SESSION_DIR 选择目录。不要同时运行两个 CLI 写入同一目录。

```sh
ID=$(node cli.ts new)
node cli.ts ask "$ID" '现在几点？'
CP=$(node cli.ts checkpoint "$ID" 'baseline')
node cli.ts ask "$ID" '主线方案'
CHILD=$(node cli.ts fork "$ID" "$CP")
node cli.ts ask "$CHILD" '分支方案'
node cli.ts show "$ID"
node cli.ts show "$CHILD"
node cli.ts list
```

`demo.ts` 在临时目录运行，结束时删除临时目录；CLI 则保留日志。每个会话一个 UUID.jsonl，第一行为版本化 header，其余每行为带 seq/ts 的事件。正常提交：校验 → 写入并 fsync → 更新内存 → 返回。每个会话一把 Promise 队列锁，锁覆盖整个 run，而不是仅覆盖 append。不同会话可以并发。回调不能重新调用同一会话的 store API（否则等待自己持有的锁）。snapshot 也排队，所以不会返回运行中的半途视图。

## 恢复策略

- idle：可以开启新 turn。
- model：已有 user 或完整 tool-result，`store.run(id, undefined, model, execute)` 从模型阶段恢复，不重复追加 user。
- tools：有 assistant toolCalls 但缺少结果。不能自动重放外部副作用。先人工查证；确认结果后可 `append` 匹配的 tool-result；无法确认则 `resolveUnknown(id, note)`，逐个处理 pending。再恢复模型阶段。新模型可能提出新的调用，真实工具运行时仍需独立审批/去重；这不是自动阻止模型重复请求的机制。
- 数据文件损坏（包括无换行的尾部）：拒绝打开，不自动截断。先备份并人工核查。写入失败使当前会话进入不可继续写入的状态；重新打开并核查磁盘。没有模拟真实断电。

## Checkpoint / Branch

Checkpoint 是已完成 turn 的日志位置标记，不是序列化快照或文件系统快照。fork 只允许 idle 前缀，复制前缀到新文件，记录 parent.id/through；原会话不变。无工具执行重放。快照/投影返回副本。分支不会恢复外部文件系统或第三方服务。

## 范围

单个活动 Store / 单进程写入者 / 可信本地目录。没有跨进程锁、身份认证、加密、磁盘配额、目录 fsync、校验和、数据库事务、自动损坏修复或 exactly-once 工具语义。创建通过临时文件和同文件系统硬链接发布，追加使用 r+ 和显式位置写入；只在单写入者前提下保持追加语义。没有防止外部修改文件。每次提交全量 replay 便于教学，大日志需增量投影/快照。部分模型文本只在流结束后提交，恢复会重新调用模型。没有保存全部执行遥测、原始提示词、模型配置或工具定义；不能保证重现真实模型输出。工具执行错误由调用方区分普通失败与结果不确定；抛出异常保留 pending。真实工具接入第四课 Runtime 后要落实权限/取消/幂等策略。

测试：`npm test`（20 项，含独立 CLI 进程重启测试）。
