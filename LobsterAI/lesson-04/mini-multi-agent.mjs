import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const MAX_DEPTH = 4;
const clone = (x) => structuredClone(x);

// A mailbox for teaching. Only local in-memory messages, no real tool/network I/O.
class Mailbox {
  queue = [];
  waiting = [];
  closed = false;
  push(value) {
    if (this.closed) return false;
    const next = this.waiting.shift();
    if (next) next(value);
    else this.queue.push(value);
    return true;
  }
  take() {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    if (this.closed) return Promise.resolve(null);
    return new Promise(resolve => this.waiting.push(resolve));
  }
  close() {
    this.closed = true;
    this.queue.length = 0;
    for (const resolve of this.waiting.splice(0)) resolve(null);
  }
}

class MiniMultiAgent {
  specs = new Map();
  roots = new Map();      // DSH session ID -> current root context
  sessions = new Map();   // native session / task-tree nodes
  bindings = new Map();   // specialist child ID -> target ID + ancestry
  durable = new Map();    // toy stand-in for Host SQLite
  events = [];
  jobs = new Map();

  constructor(specs) {
    for (const spec of specs) this.specs.set(spec.id, clone(spec));
  }

  createRoot(id, context) {
    assert(!this.sessions.has(id));
    assert(this.specs.has(context.agentId));
    this.roots.set(id, clone(context));
    this.sessions.set(id, { id, root: id, parent: null, name: 'lead', depth: 0,
      origin: 'root', status: 'running', inbox: new Mailbox() });
  }

  // Find the latest actually bound root; only follow native child headers.
  ancestorContext(id) {
    const seen = new Set();
    for (let cur = id; cur && !seen.has(cur); ) {
      if (this.roots.has(cur)) return this.roots.get(cur);
      seen.add(cur);
      const node = this.sessions.get(cur);
      if (node?.origin !== 'subagent') break;
      cur = node.parent;
    }
    return undefined;
  }

  resolveSessionContext(id) {
    const seen = new Set();
    for (let cur = id; cur && !seen.has(cur); ) {
      if (this.roots.has(cur)) return clone(this.roots.get(cur));
      seen.add(cur);
      const binding = this.bindings.get(cur);
      if (binding) {
        const spec = this.specs.get(binding.targetAgentId);
        const owner = this.ancestorContext(binding.parent);
        if (!spec || !owner) return undefined;
        return {
          ...clone(owner),
          agentId: spec.id,
          persona: spec.persona,
          allowedSkillIds: spec.skills ?? null,
          cwd: spec.cwd ?? owner.cwd,
          model: spec.model ?? this.resolveSessionContext(binding.parent)?.model,
          // policy and trace deliberately come from the current root, not spec.
        };
      }
      const node = this.sessions.get(cur);
      if (node?.origin !== 'subagent') return undefined;
      cur = node.parent;
    }
    return undefined;
  }

  ancestry(id) {
    const blocked = new Set();
    const seen = new Set();
    for (let cur = id; cur && !seen.has(cur); ) {
      seen.add(cur);
      const context = this.resolveSessionContext(cur);
      if (context) blocked.add(context.agentId);
      cur = this.sessions.get(cur)?.parent;
    }
    return blocked;
  }

  collaborators(id) {
    const context = this.resolveSessionContext(id);
    if (!context) return [];
    const current = this.specs.get(context.agentId);
    if (current?.mode === 'disabled') return [];
    const blocked = this.ancestry(id);
    return [...this.specs.values()].filter(spec =>
      spec.enabled !== false && !blocked.has(spec.id)
      && (current?.mode !== 'allowlist' || (current.allow ?? []).includes(spec.id))
      && (!Array.isArray(context.remoteAllow) || context.remoteAllow.includes(spec.id)));
  }

  skills(id, chosen, globallyDisabled = []) {
    const context = this.resolveSessionContext(id);
    if (!context) return [];
    const explicit = context.allowedSkillIds;
    const installed = ['code-review', 'research', 'docx'];
    return installed.filter(name =>
      !globallyDisabled.includes(name)
      && (explicit === null || explicit === undefined || explicit.includes(name))
      && (!Array.isArray(chosen) || (chosen.length > 0 &&
        (explicit == null || chosen.includes(name)))));
  }

  // Exact ID or unique display name, scoped to the allowed roster.
  target(id, query) {
    const allowed = this.collaborators(id);
    const exact = allowed.find(s => s.id === query);
    if (exact) return exact;
    const matches = allowed.filter(s => s.name === query);
    if (matches.length !== 1) throw Error('target unavailable or ambiguous');
    return matches[0];
  }

  nameFor(parent, suggested) {
    const base = String(suggested || 'agent').toLowerCase().replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+/, '').slice(0, 24);
    const stem = /^[a-z]/.test(base) && base !== 'lead' ? base : 'agent';
    const taken = new Set([...this.sessions.values()]
      .filter(node => node.parent === parent).map(node => node.name));
    for (let i = 1; ; i++) {
      const name = i === 1 ? stem : stem + '-' + i;
      if (!taken.has(name)) return name;
    }
  }

  async spawn(parentId, { agent_id = 'self', prompt, name, preflight, failStart }, worker) {
    const parent = this.sessions.get(parentId);
    const before = this.resolveSessionContext(parentId);
    if (!parent || !before || parent.status !== 'running') throw Error('parent unavailable');
    if (parent.depth >= MAX_DEPTH) throw Error('depth limit');
    const generic = agent_id === 'self';
    if (generic && Array.isArray(before.remoteAllow)) throw Error('remote specialist required');
    const selected = generic ? null : this.target(parentId, agent_id);

    // Model preflight represented by an async test hook.
    await preflight?.();
    const current = this.resolveSessionContext(parentId);
    if (parent.status !== 'running' || !current) throw Error('parent unavailable');
    if (generic && Array.isArray(current.remoteAllow)) throw Error('remote specialist required');
    if (selected && !this.collaborators(parentId).some(s => s.id === selected.id)) {
      throw Error('target no longer available');
    }

    const childId = randomUUID();
    const treeName = this.nameFor(parentId, name ?? selected?.id);
    if (selected) {
      const binding = { targetAgentId: selected.id, parent: parentId, root: parent.root };
      // identity is available before the first activation and before the worker begins.
      this.bindings.set(childId, binding);
      this.durable.set(childId, clone(binding));
    }

    try {
      if (failStart) throw Error('activation failed');
      const node = { id: childId, parent: parentId, root: parent.root,
        name: treeName, depth: parent.depth + 1, origin: 'subagent',
        status: 'running', inbox: new Mailbox(), controller: new AbortController() };
      this.sessions.set(childId, node);
      this.events.push({ kind: 'activation', childId, parentId, name: treeName });

      // A successful activation is not a settled result.
      const settle = (status, value) => {
        if (node.status !== 'running') return node.outcome;
        node.status = status;
        node.inbox.close();
        node.outcome = { kind: 'settled', childId, parentId, status, value };
        this.events.push(node.outcome);
        return node.outcome;
      };
      let resolveJob;
      const job = new Promise(resolve => { resolveJob = resolve; });
      this.jobs.set(childId, job);
      node.controller.signal.addEventListener('abort', () =>
        resolveJob(settle('cancelled', 'cancelled')), { once: true });
      Promise.resolve().then(() => {
        if (node.controller.signal.aborted) return null;
        return worker({
          id: childId,
          prompt,
          context: () => this.resolveSessionContext(childId),
          receive: () => node.inbox.take(),
          signal: node.controller.signal,
        });
      }).then(
        value => resolveJob(settle('done', value)),
        error => resolveJob(settle('error', error.message)),
      );
      return { kind: 'activation', childId, name: treeName, agentId: selected?.id };
    } catch (error) {
      this.bindings.delete(childId);
      this.durable.delete(childId);
      throw error;
    }
  }

  // Teaching simplification: only direct parent/child routes by the short name.
  sendMessage(fromId, name, content) {
    const from = this.sessions.get(fromId);
    if (!from || from.status !== 'running') return false;
    const target = [...this.sessions.values()].find(node =>
      node.status === 'running' && node.root === from.root
      && node.name === name && (node.parent === fromId || from.parent === node.id));
    if (!target) return false;
    const sent = target.inbox.push({ from: from.name, content });
    if (sent) this.events.push({ kind: 'message', from: fromId, to: target.id });
    return sent;
  }

  async collect(parentId, childIds) {
    for (const id of childIds) {
      if (this.sessions.get(id)?.parent !== parentId) throw Error('wrong parent');
      if (!this.jobs.has(id)) throw Error('worker not running in this engine');
    }
    return Promise.all(childIds.map(id => this.jobs.get(id)));
  }

  cancel(id) {
    const node = this.sessions.get(id);
    if (!node) return;
    for (const child of this.sessions.values()) {
      if (child.parent === id) this.cancel(child.id);
    }
    if (node.controller && node.status === 'running') node.controller.abort();
  }

  mockWrite(id) {
    const context = this.resolveSessionContext(id);
    // Illustrative, intentionally conservative. Never actually changes a file.
    return ['workspace-write', 'full-access'].includes(context?.permissionPreset);
  }

  snapshot() {
    return {
      specs: [...this.specs.values()].map(clone),
      roots: [...this.roots.entries()].map(clone),
      nodes: [...this.sessions.values()].map(({ id, root, parent, name, depth, origin, status }) =>
        ({ id, root, parent, name, depth, origin, status })),
      bindings: [...this.durable.entries()].map(clone),
    };
  }

  static restore(snapshot) {
    const engine = new MiniMultiAgent(snapshot.specs);
    engine.roots = new Map(clone(snapshot.roots));
    engine.bindings = new Map(clone(snapshot.bindings));
    engine.durable = new Map(clone(snapshot.bindings));
    for (const node of snapshot.nodes) {
      // Restore metadata and identity only; do not claim to restart a worker.
      engine.sessions.set(node.id, { ...node,
        status: node.status === 'running' && node.origin === 'subagent' ? 'suspended' : node.status,
        inbox: new Mailbox() });
    }
    return engine;
  }
}

const specs = [
  { id: 'main', name: '主助手', persona: '协调', mode: 'all', skills: null },
  { id: 'dev', name: '开发', persona: '代码审查', mode: 'allowlist',
    allow: ['main', 'research'], skills: ['code-review'], cwd: '/mock/dev', model: 'mock-code' },
  { id: 'research', name: '研究', persona: '证据核对', mode: 'all',
    skills: ['research'], cwd: '/mock/research', model: 'mock-research' },
  { id: 'editor', name: '编辑', persona: '报告编辑', mode: 'all', skills: ['docx'] },
  { id: 'disabled', name: '禁用专家', enabled: false },
];
const h = new MiniMultiAgent(specs);
const root = { agentId: 'main', persona: '协调', cwd: '/mock/project', model: 'mock-main',
  allowedSkillIds: null, coworkSessionId: 'cowork-A', traceId: 'trace-1',
  permissionPreset: 'read-only' };
h.createRoot('A', root);
h.createRoot('B', { ...root, coworkSessionId: 'cowork-B' });
let count = 0;
const pass = name => { count++; console.log('PASS ' + name); };
const noop = async () => 'done';

// Independent identities, allowed roster, and asynchronous activation.
assert.deepEqual(h.collaborators('A').map(x => x.id), ['dev', 'research', 'editor']);
await assert.rejects(h.spawn('A', { agent_id: 'disabled' }, noop), /unavailable/);
pass('roster excludes disabled and self');

const dev = await h.spawn('A', { agent_id: 'dev', prompt: 'review' }, async run => {
  const message = await run.receive(); // wait event-driven for follow-up
  return { persona: run.context().persona, message: message?.content };
});
const devContext = h.resolveSessionContext(dev.childId);
assert.equal(devContext.agentId, 'dev');
assert.equal(devContext.model, 'mock-code');
assert.equal(devContext.cwd, '/mock/dev');
assert.equal(devContext.permissionPreset, 'read-only');
assert(!h.mockWrite(dev.childId));
assert.equal(h.sessions.get(dev.childId).status, 'running');
pass('specialist persona / model / cwd / inherited permission');

assert.deepEqual(h.collaborators(dev.childId).map(s => s.id), ['research']);
await assert.rejects(h.spawn(dev.childId, { agent_id: 'main' }, noop), /unavailable/);
pass('allowlist and ancestor cycle prevention');

const generic = await h.spawn(dev.childId, { agent_id: 'self' }, noop);
assert.equal(h.resolveSessionContext(generic.childId).agentId, 'dev');
assert(!h.bindings.has(generic.childId));
await h.collect(dev.childId, [generic.childId]);
pass('same-identity child inherits native parent');

assert.deepEqual(h.skills(dev.childId), ['code-review']);
assert.deepEqual(h.skills(dev.childId, ['docx']), []);
assert.deepEqual(h.skills(dev.childId, ['code-review'], ['code-review']), []);
assert.deepEqual(h.skills('A', []), []);
pass('Skill candidate scope and empty selection');

const again = await h.spawn('A', { agent_id: 'dev' }, noop);
const elsewhere = await h.spawn('B', { agent_id: 'dev' }, noop);
assert.notEqual(again.childId, dev.childId);
assert.notEqual(again.name, dev.name);
assert.equal(elsewhere.name, dev.name);
await assert.rejects(h.collect('B', [dev.childId]), /wrong parent/);
pass('unique children and separate tree ownership');

assert(!h.sendMessage('B', again.name, 'wrong tree'));
assert(h.sendMessage('A', dev.name, 'also check tests'));
const [done] = await h.collect('A', [dev.childId]);
assert.deepEqual(done.value, { persona: '代码审查', message: 'also check tests' });
pass('follow-up message and async settlement');

const research = await h.spawn('A', { agent_id: 'research' }, async run => {
  // Execution reads the current bound context, not a copied old trace.
  await run.receive();
  return run.context().traceId;
});
h.roots.get('A').traceId = 'trace-2';
assert.equal(h.resolveSessionContext(research.childId).traceId, 'trace-2');
assert(h.sendMessage('A', research.name, 'continue'));
assert.equal((await h.collect('A', [research.childId]))[0].value, 'trace-2');
pass('latest root binding is resolved');

const restored = MiniMultiAgent.restore(h.snapshot());
assert.equal(restored.resolveSessionContext(research.childId).agentId, 'research');
assert.equal(restored.resolveSessionContext(research.childId).traceId, 'trace-2');
assert.equal(restored.jobs.size, 0);
pass('durable identity restore without pretending to restart workers');

h.sessions.set('fork', { id: 'fork', parent: 'A', origin: 'fork' });
assert.equal(h.resolveSessionContext('fork'), undefined);
pass('unbound ordinary fork cannot inherit');

h.createRoot('remote', { ...root, remoteAllow: ['research'] });
assert.deepEqual(h.collaborators('remote').map(s => s.id), ['research']);
await assert.rejects(h.spawn('remote', { agent_id: 'self' }, noop), /remote specialist/);
await assert.rejects(h.spawn('remote', { agent_id: 'dev' }, noop), /unavailable/);
pass('remote collaborator range');

let depthParent = 'A';
for (let i = 0; i < MAX_DEPTH; i++) {
  const child = await h.spawn(depthParent, { agent_id: 'self' },
    async run => run.receive());
  depthParent = child.childId;
}
await assert.rejects(h.spawn(depthParent, { agent_id: 'self' }, noop), /depth limit/);
pass('depth limit also applies to generic children');

const before = h.bindings.size;
await assert.rejects(h.spawn('A', { agent_id: 'editor', failStart: true }, noop), /activation failed/);
assert.equal(h.bindings.size, before);
assert.equal(h.durable.size, before);
await assert.rejects(h.spawn('A', { agent_id: 'editor', preflight: async () => {
  h.specs.get('editor').enabled = false;
}}, noop), /no longer available/);
pass('rollback and recheck after async preflight');

const waiting = await h.spawn('B', { agent_id: 'research' }, async run => run.receive());
h.cancel(waiting.childId);
assert.equal((await h.collect('B', [waiting.childId]))[0].status, 'cancelled');
const failed = await h.spawn('B', { agent_id: 'research' }, async () => { throw Error('mock failure'); });
assert.equal((await h.collect('B', [failed.childId]))[0].status, 'error');
h.cancel('A'); // also settles the depth-test subtree
pass('cancellation and error settlement');

// Two parallel specialists settle in a different order; collect respects requested order.
const par1 = await h.spawn('B', { agent_id: 'dev', name: 'parallel-dev' },
  async run => (await run.receive()).content);
const par2 = await h.spawn('B', { agent_id: 'research', name: 'parallel-research' },
  async run => (await run.receive()).content);
const collected = h.collect('B', [par1.childId, par2.childId]);
assert(h.sendMessage('B', par2.name, 'second finished first'));
await h.jobs.get(par2.childId);
assert.equal(h.sessions.get(par1.childId).status, 'running');
assert(h.sendMessage('B', par1.name, 'first finished second'));
assert.deepEqual((await collected).map(x => x.value),
  ['first finished second', 'second finished first']);
pass('parallel activation and event-driven result collection');

assert.equal(count, 15);
console.log('All 15 multi-agent checks passed.');

