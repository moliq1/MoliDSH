import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const dir = mkdtempSync(join(tmpdir(), 'mini-harness-'))
const file = join(dir, 'state.json')
let db = { memory: [], sessions: {} }
function save(agent, scope, project, content) {
  if (scope === 'project' && !project) throw Error('missing project')
  const key = scope === 'project' ? project : null
  if (!db.memory.some(m => m.agent === agent &&
      m.key === key && m.content === content)) {
    db.memory.push({ agent, key, content })
  }
}
function recall(agent, project) {
  return db.memory.filter(m => m.agent === agent &&
    (m.key === null || m.key === project)).map(m => m.content)
}
function open(id) {
  return db.sessions[id] ??= { events: [], nodes: [], generation: 0 }
}
function append(s, role, text, id = null) {
  const seq = s.events.length
  s.events.push({ seq, role, text, id })
  s.nodes.push(seq)
}
function view(s) {
  return s.nodes.map(n => s.events[n])
}
function compact(s, first, last, summary) {
  const i = s.nodes.indexOf(first)
  const j = s.nodes.indexOf(last)
  const rows = view(s)
  if (i < 0 || j < i || !summary.trim()) throw Error('bad range')
  if (j >= rows.findLastIndex(r => r.role === 'user')) {
    throw Error('protect current turn')
  }
  const part = rows.slice(i, j + 1)
  for (const [k, row] of part.entries()) {
    if (row.role === 'call' &&
        (part[k+1]?.role !== 'tool' || part[k+1].id !== row.id)) {
      throw Error('split call')
    }
    if (row.role === 'tool' &&
        (part[k-1]?.role !== 'call' || part[k-1].id !== row.id)) {
      throw Error('orphan result')
    }
  }
  const seq = s.events.length
  s.events.push({ seq, role: 'summary', text: summary })
  s.nodes.splice(i, j - i + 1, seq)
  s.generation++
}
function budget(w, output) {
  const r = Math.min(output, Math.floor(w * 0.15))
  const h = Math.min(8192, Math.max(256, Math.floor(w * 0.10)))
  const t = Math.floor(Math.min(w * 0.8, w - r - h))
  if (t <= 1) return null
  return [t, Math.min(Math.floor((w - r) * 0.16), 20000, t - 1)]
}
function retry(before, after, fits, left, cancelled = false) {
  return !cancelled && after > before && fits && left > 0
}

try {
  save('dev', 'global', null, '中文')
  save('dev', 'project', 'A', 'pnpm')
  save('dev', 'project', 'A', 'pnpm')
  assert.equal(db.memory.length, 2)
  assert.throws(() => save('dev', 'project', null, 'x'), /missing project/)
  assert.deepEqual(recall('dev', 'A'), ['中文', 'pnpm'])
  assert.deepEqual(recall('dev', 'B'), ['中文'])
  assert.deepEqual(recall('writer', 'A'), [])

  const s = open('S1')
  append(s, 'user', '诊断失败用例')
  append(s, 'call', 'pnpm test', 't1')
  append(s, 'tool', 'retry.test.ts failed', 't1')
  append(s, 'assistant', '待检查超时')
  append(s, 'user', '只解释，别改文件')
  append(s, 'assistant', '先核实重试边界')
  assert.throws(() => compact(s, 1, 1, 'x'), /split call/)
  assert.throws(() => compact(s, 2, 3, 'x'), /orphan result/)
  assert.throws(() => compact(s, 1, 4, 'x'), /protect current turn/)
  assert.equal(s.generation, 0)
  compact(s, 1, 3, 'retry.test.ts 失败，超时原因待查')
  assert.deepEqual(s.nodes, [0, 6, 4, 5])
  assert.equal(s.events[2].text, 'retry.test.ts failed')
  writeFileSync(file, JSON.stringify(db))
  db = JSON.parse(readFileSync(file, 'utf8'))
  const restored = open('S1')
  assert.deepEqual(restored.nodes, [0, 6, 4, 5])
  assert.equal(view(restored)[2].text, '只解释，别改文件')
  assert.deepEqual(view(open('S2')), [])
  assert.deepEqual(recall('dev', 'A'), ['中文', 'pnpm'])
  assert.deepEqual(budget(64000, 8192), [49408, 8929])
  assert.deepEqual(budget(4096, 8192), [3073, 557])
  assert.deepEqual(budget(1000000, 65536), [800000, 20000])
  assert.equal(retry(0, 0, true, 1), false)
  assert.equal(retry(0, 1, false, 1), false)
  assert.equal(retry(0, 1, true, 0), false)
  assert.equal(retry(0, 1, true, 1, true), false)
  assert.equal(retry(0, restored.generation, true, 1), true)
  console.log('Surface:', restored.nodes.join(' -> '))
  console.log('All 23 session checks passed.')
} finally {
  rmSync(dir, { recursive: true, force: true })
}

