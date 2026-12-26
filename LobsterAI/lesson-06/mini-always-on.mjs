import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'mini-assistant-'))
const file = join(dir, 'inbox.json')
const read = () => JSON.parse(readFileSync(file, 'utf8'))
const save = data => writeFileSync(file, JSON.stringify(data))
const group = []
const seen = new Set()
const running = new Set()
const runs = []
let effects = 0

function next(anchor, interval, now) {
  if (interval <= 0) throw Error('invalid interval')
  if (now < anchor) return anchor
  return anchor + (Math.floor((now - anchor) / interval) + 1) * interval
}

async function tick(task, clock, generate, deliver) {
  if (!task.enabled || clock.now < task.due || running.has(task.id)) return null
  running.add(task.id)
  const run = { taskId: task.id, id: 'R' + (runs.length + 1),
    status: 'running', delivery: 'not_requested' }
  runs.push(run)
  try {
    run.summary = await generate(run.id)
    run.status = 'success'
    if (task.chat) {
      try {
        await deliver(task.chat, run.summary)
        run.delivery = 'delivered'
      } catch (err) {
        run.delivery = 'not_delivered'
        run.deliveryError = err.message
      }
    }
  } catch (err) {
    run.status = 'error'
    run.error = err.message
  } finally {
    task.due = next(task.anchor, task.interval, clock.now)
    running.delete(task.id)
  }
  return run
}

function inbound(e) {
  const key = JSON.stringify([e.platform, e.bot, e.messageId])
  if (e.messageId && seen.has(key)) return null
  if (e.messageId) seen.add(key)
  return JSON.stringify([e.platform, e.bot, e.chat, e.topic, e.agent])
}
function approval(p, event, now) {
  if (p.done) return 'closed'
  if (now >= p.deadline) {
    p.done = true
    return 'deny'
  }
  if (!event.sender || event.sender !== p.sender || event.route !== p.route)
    return 'ignore'
  if (!['同意', '拒绝'].includes(event.text)) return 'ignore'
  p.done = true
  return event.text === '同意' ? 'allow_once' : 'deny'
}

// 演示先持久记录再调用。只使用实验内部生成的命令编号。
function receive(id, crash = '') {
  const db = read()
  if (Object.hasOwn(db, id)) return db[id].state
  db[id] = { state: 'prepared' }
  save(db)
  if (crash === 'prepared') return 'offline'
  return execute(id, crash)
}
function execute(id, crash) {
  const db = read()
  if (db[id]?.state !== 'prepared') throw Error('bad state')
  db[id].state = 'executing'
  save(db)
  if (crash === 'before') return 'offline'
  effects++ // 模拟向桌面提交一次消息
  if (crash === 'after') return 'offline'
  db[id] = { state: 'applied', result: 'submitted' }
  save(db)
  return 'applied'
}
function reconcile(id, completeHistory, newPermit) {
  const row = read()[id]
  if (row?.state === 'applied') return row.result
  if (row?.state !== 'prepared' || !completeHistory) return 'unknown'
  if (!newPermit) return 'wait'
  return execute(id)
}

try {
  save({})
  const task = { id: 'T1', due: 480, anchor: 480, interval: 15,
    enabled: true, chat: 'G1' }
  const clock = { now: 479 }
  const report = () => '构建 184，retry.test.ts 失败'
  const send = (chat, text) => group.push({ chat, text })
  assert.equal(next(480, 15, 517), 525)
  assert.equal(next(480, 15, 480), 495)
  assert.throws(() => next(480, 0, 480), /invalid/)
  assert.equal(await tick(task, clock, report, send), null)
  clock.now = 480
  let release
  const wait = new Promise(resolve => { release = resolve })
  const first = tick(task, clock, () => wait, send)
  assert.equal(await tick(task, clock, report, send), null)
  clock.now = 517
  release(report())
  const r1 = await first
  assert.equal(r1.delivery, 'delivered')
  assert.equal(task.due, 525)
  assert.equal(group.length, 1)

  clock.now = 525
  const r2 = await tick(task, clock, report, () => { throw Error('offline') })
  assert.equal(r2.status, 'success')
  assert.equal(r2.delivery, 'not_delivered')
  assert.equal(r2.deliveryError, 'offline')
  assert.equal(group.length, 1)
  clock.now = 540
  const r3 = await tick(task, clock, () => { throw Error('no data') }, send)
  assert.equal(r3.status, 'error')
  assert.equal(r3.delivery, 'not_requested')
  assert.equal(running.size, 0)

  const msg = { platform: 'feishu', bot: 'b1', chat: 'G1', topic: 't1',
    agent: 'dev', messageId: 'm1', sender: 'lin' }
  const route = inbound(msg)
  assert.equal(inbound(msg), null)
  assert.notEqual(inbound({ ...msg, bot: 'b2' }), route)
  assert.notEqual(inbound({ ...msg, messageId: 'm2', topic: 't2' }), route)
  const p = { route, sender: 'lin', deadline: 550 }
  const yes = { route, sender: 'lin', text: '同意' }
  assert.equal(approval(p, { ...yes, sender: 'zhou' }, 541), 'ignore')
  assert.equal(approval(p, { ...yes, sender: '' }, 541), 'ignore')
  assert.equal(approval(p, yes, 542), 'allow_once')
  assert.equal(approval(p, yes, 543), 'closed')
  assert.equal(approval({ ...p, done: false }, yes, 550), 'deny')

  assert.equal(receive('C1', 'prepared'), 'offline')
  assert.equal(reconcile('C1', false, true), 'unknown')
  assert.equal(reconcile('C1', true, false), 'wait')
  assert.equal(reconcile('C1', true, true), 'applied')
  assert.equal(receive('C1'), 'applied')
  assert.equal(reconcile('C1', true, true), 'submitted')
  assert.equal(effects, 1)
  receive('C2', 'before')
  assert.equal(reconcile('C2', true, true), 'unknown')
  assert.equal(effects, 1)
  receive('C3', 'after')
  assert.equal(reconcile('C3', true, true), 'unknown')
  assert.equal(effects, 2)
  assert.equal(read().C2.state, read().C3.state)
  console.table(runs)
  console.log('All 35 assistant checks passed.')
} finally {
  rmSync(dir, { recursive: true, force: true })
}

