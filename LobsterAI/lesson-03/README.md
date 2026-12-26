# 03 · Tool Disclosure 与 Approval Guard

[课程原文](https://moliq1.github.io/notes/lobsterai-05/) · [六课目录](../README.md)

从工具已注册但不可见开始，验证会话级解锁、MCP 过滤、执行前拦截和审批结果。

在本目录中使用 Node.js 22 或更高版本运行，无需安装依赖。

```bash
node mini-tool-governance.mjs
```

| 入口 | 通过标志 |
| --- | --- |
| [mini-tool-governance.mjs](mini-tool-governance.mjs) | `All 13 governance checks passed.` |

### 练习 A：增加一个工具组

加入一个新的 Mock Image Tool，使它在普通会话中隐藏。添加一个对应的 Skill 触发器，并编写测试验证：未解锁直接调用拒绝、A 启用后可见、B 的视图不变、没有安装的 capability 返回 unavailable。不要修改已有工具的执行器。

### 练习 B：支持 include + exclude

将当前 `deny Set` 换成每个模拟 MCP server 的配置，先 include，再 exclude。分别测试完整 public name 和 suffix；检查一个工具虽然曾被披露，但用户热更新 filter 后直接命名仍被拒绝。比较上面真实 `isPublicMcpToolAllowed` 的判断顺序。

### 练习 C：验证并发审批的归属

并行发起两次 mock write，不复用 callId；将第一个请求拒绝、第二个同意，再验证只有第二个结果进入 results。随后发起一个请求，dispose 它所属 Session，确保待决调用全部结束而其他 Session 不受影响。任务是为原有示例增加断言，不是实际写文件。
