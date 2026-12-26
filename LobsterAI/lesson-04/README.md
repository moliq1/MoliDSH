# 04 · Multi-Agent 与 Persona Scope

[课程原文](https://moliq1.github.io/notes/lobsterai-06/) · [六课目录](../README.md)

沿着主任务和专家子任务的关系，检查角色、工作目录、权限、结果与取消信号的归属。

在本目录中使用 Node.js 22 或更高版本运行，无需安装依赖。

```bash
node mini-multi-agent.mjs
```

| 入口 | 通过标志 |
| --- | --- |
| [mini-multi-agent.mjs](mini-multi-agent.mjs) | `All 15 multi-agent checks passed.` |

### 练习 A：支持同一 Agent 多会话

新增一个设计专家 Spec。让两个不同 root 分别创建三次设计专家子任务，确保：

- 所有 childId 都互不相同。
- 同一个 root 下名称不冲突，跨 root 可有相同树名称。
- 不可向其他 root 的 child 发送消息或收集结果。
- 新的角色配置不应该覆盖已经属于其他身份的 Session。

### 练习 B：模拟动态的 Persona 与 Skill Provider

将 hardcoded persona 字符串换成一个由角色身份选择的内存 Markdown map；给两个专家不同的 SOUL/AGENTS 内容和 Skill allowlist。在 worker 执行时输出当前 resolveSessionContext(id) 的角色和技能集合，修改任一专家 spec 后重新装配，并验证另一个专家的角色没受影响。不要直接把所有 Agent 的人设拼接成一个大 System Prompt。

进阶：模拟一个全局偏好和一个项目 A 私有线索；专家位于 project B 时，只注入全局与 B 的内容，不能直接拼接所有项目。不需要读实际个人文档。

### 练习 C：并发任务与失败补偿

让 Root 同时委派三个 Mock Worker，其中 B 先完成、A 后完成，C 失败。收集三种终态并生成一份报告，必须明确 C 没有产生有效结果；进一步模拟在 B 预检时目标被禁用、或者未完成时被取消。测试 parent、childId、根会话归属与错误回滚，不使用 sleep 来猜测任务已经运行完。

### 练习 D：持久绑定表示的是身份，而不是旧权限

对一个已经委派到 research 的 Session 保存快照，然后恢复新实例并修改 root trace 与 permissionPreset。检查 research 的身份与对应角色仍然存在，当前 trace/权限应该跟随新绑定，不能依赖启动时复制的旧布尔值。尝试向恢复的 suspended worker 请求 collect，程序应该报告尚无 live worker，而非伪装已经恢复执行。这为第五课 Session 恢复建立直觉。
