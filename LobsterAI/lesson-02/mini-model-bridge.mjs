import assert from 'node:assert/strict';

class MiniLLM {
  nativeRoutes = new Set(['deepseek-official']);
  providers = new Map();
  sessions = new Map();

  // 完整快照同步；模拟 Model Bridge 的 route 所有权
  syncProviders(entries) {
    const next = new Map();
    const skipped = [];
    for (const entry of entries) {
      if (this.nativeRoutes.has(entry.id)) {
        skipped.push(entry.id);
        continue;
      }
      if (!factories[entry.api]) {
        throw new Error('Unsupported API: ' + entry.api);
      }
      next.set(entry.id, {
        models: new Set(entry.models),
        stream: factories[entry.api],
      });
    }

    // 只有全部构建成功后才替换
    this.providers = next;
    return {
      routes: [...next.keys()],
      skipped,
    };
  }

  selectModel(session, provider, model) {
    if (!this.providers.get(provider)?.models.has(model)) {
      throw new Error('Unknown model');
    }
    this.sessions.set(session, { provider, model });
  }

  async *stream(session, prompt) {
    const { provider, model } = this.sessions.get(session);
    const profile = this.providers.get(provider);
    if (!profile?.models.has(model)) {
      throw new Error('Model no longer registered');
    }
    yield* profile.stream(model, prompt);
  }
}

// 模拟协议实现，不连接真实模型
const factories = {
  'openai-completions': async function* (model, prompt) {
    yield { type: 'text-delta', text: '[Completions] ' + model };
    yield { type: 'text-delta', text: ': ' + prompt };
    yield { type: 'finish' };
  },
  'anthropic-messages': async function* (model, prompt) {
    yield { type: 'text-delta', text: '[Messages] ' + model };
    yield { type: 'text-delta', text: ': ' + prompt };
    yield { type: 'finish' };
  },
};

async function collect(stream) {
  let text = '';
  for await (const chunk of stream) {
    if (chunk.type === 'text-delta') text += chunk.text;
  }
  return text;
}

const llm = new MiniLLM();
const qwen = {
  id: 'local-qwen',
  api: 'openai-completions',
  models: ['qwen'],
};
const cloud = {
  id: 'cloud-a',
  api: 'anthropic-messages',
  models: ['model-a'],
};

// 1. 首次注册
assert.deepEqual(llm.syncProviders([qwen]).routes, ['local-qwen']);
llm.selectModel('session-a', 'local-qwen', 'qwen');

// 2. 热更新并新增第二个 Provider；Session A 不受重新选择影响
assert.deepEqual(llm.syncProviders([qwen, cloud]).routes,
  ['local-qwen', 'cloud-a']);
llm.selectModel('session-b', 'cloud-a', 'model-a');

// 3. 同一个接口，两个独立的会话和协议
const [a, b] = await Promise.all([
  collect(llm.stream('session-a', 'hello')),
  collect(llm.stream('session-b', 'hello')),
]);
assert.equal(a, '[Completions] qwen: hello');
assert.equal(b, '[Messages] model-a: hello');
console.log(a);
console.log(b);

// 4. 无效配置在提交前失败，旧快照仍生效
assert.throws(() => llm.syncProviders([
  qwen, { id: 'bad', api: 'unknown', models: ['x'] },
]), /Unsupported API/);
assert.equal(await collect(llm.stream('session-b', 'still here')),
  '[Messages] model-a: still here');

// 5. 模拟外部插件的 route 所有权
const conflict = llm.syncProviders([
  cloud, { ...qwen, id: 'deepseek-official' },
]);
assert.deepEqual(conflict.skipped, ['deepseek-official']);
assert.deepEqual(conflict.routes, ['cloud-a']);
assert(llm.nativeRoutes.has('deepseek-official'));

// 6. 删除 Provider 后，引用旧 route 的会话报错
await assert.rejects(
  collect(llm.stream('session-a', 'hello')), /no longer registered/,
);
assert.equal(await collect(llm.stream('session-b', 'hello')), b);

// 7. 清空所有本插件拥有的 Provider
assert.deepEqual(llm.syncProviders([]).routes, []);
assert(llm.nativeRoutes.has('deepseek-official'));
console.log('All 7 checks passed.');

