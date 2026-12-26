import assert from 'node:assert/strict';

// All executors below are mock functions; no actual tool, file or network calls.
const registry = new Map([
  ['read', { group: null, write: false }],
  ['excel_read', { group: 'excel', write: false }],
  ['excel_write', { group: 'excel', write: true }],
  ['browser_lookup', { group: 'browser', write: false }],
  ['mcp_export', { group: null, write: true }],
  ['private_terminal', { group: null, write: false, hardDeny: true }],
]);
const groups = new Set(['excel', 'browser', 'ppt']);
const skillGroups = new Map([['xlsx', 'excel'], ['browser-skill', 'browser']]);
const presets = new Set(['read-only', 'workspace-write', 'full-access']);

class Governance {
  sessions = new Map();
  pending = new Map();
  active = new Map();
  results = [];
  nextId = 0;

  createSession(id, preset = 'workspace-write', admitted = []) {
    if (!presets.has(preset) || this.sessions.has(id)) throw Error('invalid session');
    const s = { unlocked: new Set(admitted.filter(g => groups.has(g))),
      deny: new Set(), preset, revision: 0 };
    this.sessions.set(id, s);
    return s;
  }

  session(id) {
    const s = this.sessions.get(id);
    if (!s) throw Error('session missing');
    return s;
  }

  // The registry is the source of candidate names, not the previous visible list.
  visible(id) {
    const s = this.session(id);
    const names = [...registry.keys()].filter(name => !this.block(s, name));
    const mounted = [...registry.keys()].some(name => {
      const tool = registry.get(name);
      return tool.group && !tool.hardDeny && !s.deny.has(name);
    });
    return mounted ? [...names, 'lobster_enable_tools'] : names;
  }

  block(s, name) {
    const tool = registry.get(name);
    if (!tool) return 'tool missing';
    if (tool.hardDeny) return 'hard guard';
    if (s.deny.has(name)) return 'MCP/tool filter';
    if (tool.group && !s.unlocked.has(tool.group)) return 'capability locked';
    return null;
  }

  unlock(id, requested) {
    const s = this.session(id);
    const enabled = {};
    const unavailable = [];
    for (const g of new Set(requested.filter(v => typeof v === 'string')
      .map(v => v.trim().toLowerCase()).filter(v => groups.has(v)))) {
      if (!s.unlocked.has(g)) {
        s.unlocked.add(g);
        s.revision++;
      }
      const names = [...registry.keys()].filter(name =>
        registry.get(name).group === g && !this.block(s, name));
      if (names.length) enabled[g] = names;
      else unavailable.push(g);
    }
    return { enabled, unavailable };
  }

  skillResult(id, skill, ok) {
    const group = skillGroups.get(skill);
    if (ok && group) this.unlock(id, [group]);
  }

  setFilter(id, deny) {
    const s = this.session(id);
    s.deny = new Set(deny);
    s.revision++;
  }

  setPreset(id, preset) {
    if (!presets.has(preset)) throw Error('unknown preset');
    const s = this.session(id);
    if (s.preset !== preset) {
      s.preset = preset;
      s.revision++;
    }
  }

  evaluate(s, name) {
    const reason = this.block(s, name);
    if (reason) return { kind: 'deny', reason };
    const tool = registry.get(name);
    if (!tool.write) return { kind: 'allow' };
    if (s.preset === 'read-only') return { kind: 'deny', reason: 'read-only' };
    if (s.preset === 'full-access') return { kind: 'allow' };
    return { kind: 'ask' }; // teaching policy: all mock writes ask in workspace-write
  }

  // A decision applies only to an active request with that callId.
  answer(callId, allow) {
    const pending = this.pending.get(callId);
    if (!pending) return false;
    pending.finish(allow ? 'allow' : 'deny');
    return true;
  }

  waitForDecision(callId, signal) {
    return new Promise(resolve => {
      const finish = decision => {
        if (!this.pending.delete(callId)) return;
        signal.removeEventListener('abort', onAbort);
        resolve(decision);
      };
      const onAbort = () => finish('cancel');
      this.pending.set(callId, { finish });
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
  }

  async invoke(id, name, args, callerSignal) {
    const s = this.session(id);
    const callId = ++this.nextId;
    const controller = new AbortController();
    const signal = controller.signal;
    const relayAbort = () => controller.abort();
    callerSignal?.addEventListener('abort', relayAbort, { once: true });
    if (callerSignal?.aborted) controller.abort();
    this.active.set(callId, { id, controller });

    const stop = reason => ({ ok: false, callId, reason });
    try {
      if (signal.aborted) return stop('cancelled');
      const decision = this.evaluate(s, name);
      if (decision.kind === 'deny') return stop(decision.reason);

      const revision = s.revision;
      // This is a toy JSON-only snapshot, not a cryptographic proof.
      const fingerprint = JSON.stringify(args);
      let permit = decision.kind === 'allow' ? callId : null; // never global
      if (decision.kind === 'ask') {
        const answer = await this.waitForDecision(callId, signal);
        if (answer !== 'allow') return stop(answer === 'cancel' ? 'cancelled' : 'user denied');
        permit = callId; // only after a matching pending request returned allow
      }

      // Final invocation boundary: check after await, immediately before mock execution.
      if (signal.aborted) return stop('cancelled');
      if (this.sessions.get(id) !== s || revision !== s.revision) return stop('policy changed');
      if (fingerprint !== JSON.stringify(args)) return stop('arguments changed');
      const blocked = this.block(s, name);
      if (blocked) return stop(blocked);
      if (permit !== callId) return stop('approval missing');
      permit = null; // consumed by this invocation
      const result = { ok: true, id, callId, tool: name, args: JSON.parse(fingerprint) };
      this.results.push(result); // mock execution only
      return result;
    } finally {
      callerSignal?.removeEventListener('abort', relayAbort);
      this.pending.delete(callId);
      this.active.delete(callId);
    }
  }

  disposeSession(id) {
    this.sessions.delete(id);
    for (const call of this.active.values()) {
      if (call.id === id) call.controller.abort();
    }
  }
}

// Integration-style unit checks for disclosure AND approval.
const g = new Governance();
let count = 0;
function passed(label) { count++; console.log('PASS ' + label); }
const lastPending = () => [...g.pending.keys()].at(-1);
g.createSession('A');
g.createSession('B');

assert.deepEqual(g.visible('A'), ['read', 'mcp_export', 'lobster_enable_tools']);
assert.equal((await g.invoke('A', 'excel_read', {})).reason, 'capability locked');
passed('registered-but-hidden tool / direct call refused');

const enabled = g.unlock('A', ['EXCEL', 'excel', 'ppt', 'invalid']);
assert.deepEqual(enabled.enabled.excel, ['excel_read', 'excel_write']);
assert.deepEqual(enabled.unavailable, ['ppt']);
assert(g.visible('A').includes('excel_write'));
assert(!g.visible('B').includes('excel_write'));
passed('on-demand disclosure and session isolation');

g.skillResult('B', 'xlsx', false);
assert(!g.visible('B').includes('excel_read'));
g.skillResult('B', 'xlsx', true);
assert(g.visible('B').includes('excel_read'));
passed('only successful skill loads unlock tools');

g.createSession('restored', 'read-only', ['browser']);
assert(g.visible('restored').includes('browser_lookup'));
assert(!g.visible('restored').includes('excel_read'));
passed('pre-unlocked groups restore session view');

g.setFilter('A', ['mcp_export', 'excel_write']);
g.unlock('A', ['excel']);
assert(!g.visible('A').includes('excel_write'));
assert.equal((await g.invoke('A', 'mcp_export', {})).reason, 'MCP/tool filter');
assert.equal((await g.invoke('A', 'excel_write', {})).reason, 'MCP/tool filter');
passed('deny masks survive unlock and direct calls');
g.setFilter('A', []);

g.setPreset('A', 'read-only');
assert(g.visible('A').includes('excel_write')); // disclosed is NOT authorized
assert.equal((await g.invoke('A', 'excel_write', {})).reason, 'read-only');
assert((await g.invoke('A', 'excel_read', {})).ok);
passed('disclosure and execution authority are separate');

g.setPreset('A', 'workspace-write');
const request = g.invoke('A', 'excel_write', { cell: 'A1', value: 1 });
const id = lastPending();
const before = g.results.length;
assert(g.pending.has(id));
assert.equal(g.results.length, before); // no mock write before approval
assert(g.answer(id, true));
assert((await request).ok);
assert.equal(g.results.length, before + 1);
assert(!g.answer(id, true));
passed('allow once, no early execution or approval replay');

const refused = g.invoke('A', 'excel_write', { cell: 'A2' });
assert(g.answer(lastPending(), false));
assert.equal((await refused).reason, 'user denied');
assert.equal(g.results.length, before + 1);
passed('user denial');

const params = { cell: 'A3', value: 1 };
const changed = g.invoke('A', 'excel_write', params);
params.value = 2; // simulate mutation during an approval wait
assert(g.answer(lastPending(), true));
assert.equal((await changed).reason, 'arguments changed');
passed('argument changes invalidate approval');

const stale = g.invoke('A', 'excel_write', { cell: 'A4' });
g.setPreset('A', 'read-only');
assert(g.answer(lastPending(), true));
assert.equal((await stale).reason, 'policy changed');
passed('permission changes invalidate approval');

g.setPreset('A', 'workspace-write');
const cancel = new AbortController();
const aborted = g.invoke('A', 'excel_write', {}, cancel.signal);
const cancelledId = lastPending();
cancel.abort();
assert.equal((await aborted).reason, 'cancelled');
assert(!g.answer(cancelledId, true));
passed('cancellation clears pending approval');

const disposed = g.invoke('B', 'excel_write', {});
g.disposeSession('B');
assert.equal((await disposed).reason, 'cancelled');
assert.equal(g.pending.size, 0);
assert.equal(g.active.size, 0);
passed('session disposal cancels active approval');

g.setPreset('A', 'full-access');
assert.equal((await g.invoke('A', 'private_terminal', {})).reason, 'hard guard');
assert((await g.invoke('A', 'excel_write', { cell: 'A5' })).ok);
passed('full-access does not override hard deny');
assert.equal(count, 13);
console.log('All 13 governance checks passed.');

