# 02 · Model Bridge 与 Host Tools

[课程原文](https://moliq1.github.io/notes/lobsterai-04/) · [六课目录](../README.md)

比较两种模型协议和路由热更新，再跟踪工具描述符从注册到 HTTP 回调、取消与注销的全过程。

在本目录中使用 Node.js 22 或更高版本运行，无需安装依赖。

```bash
node mini-model-bridge.mjs
node mini-host-tools.mjs
```

| 入口 | 通过标志 |
| --- | --- |
| [mini-model-bridge.mjs](mini-model-bridge.mjs) | `All 7 checks passed.` |
| [mini-host-tools.mjs](mini-host-tools.mjs) | `All 7 host tool checks passed.` |

第一个脚本使用模拟模型。第二个脚本在本机回环地址开启临时 HTTP 服务，完成断言后关闭。无需模型密钥。

## 扩展练习

将以下窗口检查和推理等级映射插入模型脚本，试着把预留输出增加一个 token。

```javascript
function preflight(inputEstimate, outputReserve, sessionWindow) {
  if (inputEstimate + outputReserve > sessionWindow) {
    throw new Error('Context window exceeded');
  }
  return true;
}

const thinkingLevelMap = {
  off: null,
  low: 'minimal',
  high: 'high',
};

assert.equal(preflight(900, 100, 1000), true)
assert.throws(() => preflight(900, 101, 1000), /exceeded/)
assert.equal(thinkingLevelMap.low, 'minimal')
```

将下段放在 Host Tools 脚本的第 7 步之前。保留原来的工具，并验证新增的模拟研究工具能通过本机回调执行。

```javascript
const researchProvider = {
  listDescriptors: () => [{
    name: 'research_get_financial_summary',
    description: '查询虚拟财务摘要',
    inputSchema: {
      type: 'object',
      properties: { ticker: { type: 'string' } },
      required: ['ticker']
    }
  }],
  async execute(name, args, context) {
    if (name !== 'research_get_financial_summary'
        || typeof args.ticker !== 'string') {
      throw new Error('Invalid research request');
    }
    context.signal?.throwIfAborted();
    return { ticker: args.ticker, text: 'Mock financial summary' };
  }
};

// 完整快照：不必改变 Registry 的通用转发函数。
syncHostTools(collectDescriptors([provider, researchProvider]));

const report = await invoke('research_get_financial_summary', { ticker: 'DEMO' })
assert.equal(report.ticker, 'DEMO')
```
