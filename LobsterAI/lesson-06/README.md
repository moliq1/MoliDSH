# 06 · Scheduler、IM 与 Remote Control

[课程原文](https://moliq1.github.io/notes/lobsterai-08/) · [六课目录](../README.md)

用虚拟时钟推进计划，制造群消息投递失败，并在远程命令执行前后模拟断线。对比两种故障在收件箱留下的证据。

在本目录中使用 Node.js 22 或更高版本运行，无需安装依赖。

```bash
node mini-always-on.mjs
```

| 入口 | 通过标志 |
| --- | --- |
| [mini-always-on.mjs](mini-always-on.mjs) | `All 35 assistant checks passed.` |

## 扩展练习

每次把一段代码放到原脚本最后的 `try` 块内、输出检查结果前，独立运行。下一段练习请从原脚本重新开始。

### 练习一 · 证明关闭的任务不会启动

```javascript
clock.now = task.due
task.enabled = false
assert.equal(await tick(task, clock, report, send), null)
assert.equal(runs.length, 3)
assert.equal(group.length, 1)
```

### 练习二 · 修复投递，不再执行模型

```javascript
const resent = new Set()
function resend(run) {
  if (run.delivery !== 'not_delivered' || resent.has(run.id)) return false
  send('G1', run.summary)
  resent.add(run.id)
  return true
}
assert.equal(resend(r2), true)
assert.equal(resend(r2), false)
assert.equal(group.length, 2)
assert.equal(runs.length, 3)
```

### 练习三 · 证明两种断线不能用同一种重试策略

```javascript
const before = effects
assert.equal(receive('C3'), 'executing')
assert.equal(reconcile('C3', true, true), 'unknown')
assert.equal(reconcile('missing', true, true), 'unknown')
assert.equal(effects, before)
```
