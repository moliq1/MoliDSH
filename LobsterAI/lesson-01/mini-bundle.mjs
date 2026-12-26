// 只模拟本课配置的装配顺序，不启动 DSH 或 Cordis。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as search from './plugins/my-search-bridge.mjs'
import * as research from './plugins/stock-research.mjs'
import * as finance from './plugins/financial-data.mjs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const manifest = JSON.parse(read('./package.json'))
const registry = new Map([search, research, finance].map(p => ['./plugins/' + p.name + '.mjs', p]))
const base = new Map([
  ['schedule', {}], ['office-kit', {}],
  ['compaction-basic', { headroomTokens: 4096 }], ['agent-loop', {}]
])
const pending = new Map()

// 只识别两份练习文件中的固定格式，其他语法直接报错。
function patch(text) {
  let id
  let inserting = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line === '- insert:') { inserting = true; id = undefined; continue }
    if (line.startsWith('- id: ')) { id = line.slice(6); continue }
    if (inserting && id && line.startsWith('name: ')) {
      const plugin = registry.get(line.slice(6).replaceAll("'", ''))
      if (!plugin || plugin.name !== id) throw Error('Unknown plugin: ' + id)
      pending.set(id, plugin)
    } else if (!inserting && base.has(id) && line === 'disabled: true') {
      base.delete(id)
    } else if (!inserting && base.has(id) && line === 'config:') {
      continue
    } else if (!inserting && base.has(id) && /^headroomTokens: \d+$/.test(line)) {
      base.get(id).headroomTokens = Number(line.split(' ')[1])
    } else throw Error('Unsupported patch line: ' + raw)
  }
}
for (const path of manifest.dsh.bundle.patch) patch(read(path))
const ctx = { web: { provider: 'offline' } }
const loaded = []
while (pending.size) {
  const ready = [...pending.values()].find(p => (p.inject ?? []).every(k => k in ctx))
  if (!ready) throw Error('Missing dependency: ' + [...pending.keys()].join(', '))
  ready.apply(ctx)
  loaded.push(ready.name)
  pending.delete(ready.name)
}
assert(base.has('agent-loop'))
assert(!base.has('schedule'))
assert(!base.has('office-kit'))
assert.equal(base.get('compaction-basic').headroomTokens, 8192)
assert(loaded.includes('my-search-bridge'))
assert(loaded.indexOf('financial-data') < loaded.indexOf('stock-research'))
assert.deepEqual(ctx.research('DEMO'), { ticker: 'DEMO', growthPercent: 20 })
assert.throws(() => ctx.research('UNKNOWN'), /Unknown demo ticker/)
console.log('Enabled:', [...base.keys()], loaded)
console.log(ctx.research('DEMO'))
console.log('All 8 bundle checks passed.')
