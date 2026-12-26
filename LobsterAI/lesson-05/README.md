# 05 · Memory、Session、Compaction

[课程原文](https://moliq1.github.io/notes/lobsterai-07/) · [六课目录](../README.md)

保存项目规则，压缩一段完整的工具调用，再从磁盘恢复会话。比较原始事件和当前 Surface 的顺序。

在本目录中使用 Node.js 22 或更高版本运行，无需安装依赖。

```bash
node mini-session-memory.mjs
```

| 入口 | 通过标志 |
| --- | --- |
| [mini-session-memory.mjs](mini-session-memory.mjs) | `All 23 session checks passed.` |

## 扩展练习

每次把一段代码放到原脚本最后的 `try` 块内、输出检查结果前，独立运行。下一段练习请从原脚本重新开始。

### 练习一 · 让新会话只继承约定

```javascript
save('dev', 'project', 'B', 'npm')
delete db.sessions.S1
assert.deepEqual(view(open('S1')), [])
assert.deepEqual(recall('dev', 'A'), ['中文', 'pnpm'])
assert.deepEqual(recall('dev', 'B'), ['中文', 'npm'])
```

### 练习二 · 复现一次压缩后的范围错误

```javascript
const nodes = restored.nodes
assert.deepEqual(nodes.filter(n => n >= 6 && n <= 4), [])
const from = nodes.indexOf(6)
const to = nodes.indexOf(4)
assert(from >= 0 && to >= from)
assert.deepEqual(nodes.slice(from, to + 1), [6, 4])
```

### 练习三 · 把“能否重试”变成可解释的结果

```javascript
function explain(before, after, fits, left, cancelled) {
  if (cancelled) return 'cancelled'
  if (left <= 0) return 'limit'
  if (after <= before) return 'unchanged'
  if (!fits) return 'still too large'
  return 'retry'
}
assert.equal(explain(1, 2, true, 1, true), 'cancelled')
assert.equal(explain(1, 2, true, 0, false), 'limit')
assert.equal(explain(1, 1, true, 1, false), 'unchanged')
assert.equal(explain(1, 2, false, 1, false), 'still too large')
```
