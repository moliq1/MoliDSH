import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

// Electron Main（模拟）：真正持有产品工具实现。
let enabled = true;
let executed = 0;
let notifyStarted;
let notifyCancelled;
const provider = {
  listDescriptors() {
    return enabled ? [{
      name: 'mock_office_read',
      description: '读取虚拟表格',
      inputSchema: {
        type: 'object',
        properties: { sheet: { type: 'string' } },
        required: ['sheet'],
      },
    }] : [];
  },
  async execute(name, args, { signal }) {
    assert.equal(name, 'mock_office_read');
    if (typeof args.sheet !== 'string') throw new Error('sheet must be a string');
    if (args.sheet === 'slow') {
      notifyStarted?.();
      try {
        await sleep(10_000, null, { signal });
      } catch (error) {
        notifyCancelled?.();
        throw error;
      }
    }
    executed++;
    return { content: [{ type: 'text', text: 'Mock sheet: ' + args.sheet }] };
  },
};
const owners = new Map();
function collectDescriptors(providers) {
  owners.clear();
  const tools = [];
  for (const p of providers) {
    for (const d of p.listDescriptors()) {
      if (!d.name || owners.has(d.name)) continue;
      owners.set(d.name, p);
      tools.push(d);
    }
  }
  return tools;
}

const secret = randomBytes(24).toString('hex');
const server = createServer(async (req, res) => {
  const reply = (status, data) => {
    if (!res.destroyed) {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    }
  };
  if (req.method !== 'POST' || req.url !== '/dsh-bridge/tool-execute') {
    return reply(404, { error: 'Unknown endpoint' });
  }
  if (req.headers.authorization !== 'Bearer ' + secret) {
    return reply(401, { error: 'Unauthorized' });
  }
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  try {
    // 只接收本例自身的有限大小 JSON。
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 16_384) return reply(413, { error: 'Too large' });
    }
    const { toolName, args, sessionId, callId } = JSON.parse(raw);
    const owner = owners.get(toolName);
    if (!owner) return reply(404, { error: 'Unknown tool' });
    const result = await owner.execute(toolName, args, {
      sessionId, callId, signal: abort.signal,
    });
    reply(200, result);
  } catch (error) {
    reply(400, { error: error.message });
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port
  + '/dsh-bridge/tool-execute';

// DSH（模拟）：这里只保存工具定义和转发函数。
const builtins = new Set(['lobster_memory_search']);
const registry = new Map();

function syncHostTools(descriptors) {
  registry.clear(); // 模拟真实动态注册的先清理、后注册
  const skipped = [];
  for (const d of descriptors) {
    if (builtins.has(d.name) || registry.has(d.name)) {
      skipped.push(d.name);
      continue;
    }
    registry.set(d.name, {
      descriptor: d,
      async execute(args, context) {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + secret,
          },
          body: JSON.stringify({
            toolName: d.name, args,
            sessionId: context.sessionId, callId: context.callId,
          }),
          signal: context.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        return body;
      },
    });
  }
  return { dynamicTools: [...registry.keys()], skipped };
}

async function invoke(name, args, signal) {
  const tool = registry.get(name);
  if (!tool) throw new Error('Tool not registered');
  return tool.execute(args, { sessionId: 's1', callId: 'c1', signal });
}

try {
  // 1. 同名 descriptor 去重，静态工具不可被动态条目覆盖。
  const specs = collectDescriptors([provider, provider]);
  assert.equal(specs.length, 1);
  assert.deepEqual(syncHostTools([
    ...specs, ...specs, { name: 'lobster_memory_search' },
  ]), { dynamicTools: ['mock_office_read'],
        skipped: ['mock_office_read', 'lobster_memory_search'] });

  // 2. 注册不会执行产品能力。
  assert.equal(executed, 0);

  // 3. DSH -> HTTP callback -> Main -> tool result。
  const result = await invoke('mock_office_read', { sheet: 'Summary' });
  assert.equal(result.content[0].text, 'Mock sheet: Summary');
  assert.equal(executed, 1);
  console.log(result.content[0].text);

  // 4. 无凭据的直接请求被拒绝。
  const unauthorized = await fetch(url, { method: 'POST' });
  assert.equal(unauthorized.status, 401);

  // 5. 宿主进行自己的参数校验。
  await assert.rejects(invoke('mock_office_read', {}), /sheet must be a string/);

  // 6. 中止 DSH fetch，宿主感知连接关闭并取消模拟工作。
  const started = new Promise(resolve => { notifyStarted = resolve; });
  const cancelled = new Promise(resolve => { notifyCancelled = resolve; });
  const abort = new AbortController();
  const running = assert.rejects(
    invoke('mock_office_read', { sheet: 'slow' }, abort.signal),
    { name: 'AbortError' },
  );
  await started;
  abort.abort();
  await running;
  await Promise.race([
    cancelled,
    sleep(2_000).then(() => { throw new Error('host cancel timed out'); }),
  ]);
  assert.equal(executed, 1);

  // 7. 禁用 Provider，重新同步，旧动态工具不可调用。
  enabled = false;
  assert.deepEqual(syncHostTools(collectDescriptors([provider])).dynamicTools, []);
  await assert.rejects(invoke('mock_office_read', { sheet: 'Summary' }),
    /Tool not registered/);
  assert(builtins.has('lobster_memory_search'));

  console.log('All 7 host tool checks passed.');
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

