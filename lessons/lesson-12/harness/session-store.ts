import { randomUUID } from 'node:crypto'
import { JsonlStorage } from './session-storage.ts'
import { parseEvent, replay } from './session-projection.ts'
import type { Entry, Execute, Header, Model, SessionEvent, ToolCall } from './session-types.ts'

class Mutex {
  private tail: Promise<void> = Promise.resolve()
  run<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work)
    this.tail = result.then(() => {}, () => {}) // a rejected task does not poison the queue
    return result
  }
}
type Stored = { header: Header; entries: Entry[]; lock: Mutex; poisoned: boolean }
export class SessionStore {
  private storage: JsonlStorage
  private sessions = new Map<string, Stored>()
  private constructor(storage: JsonlStorage) { this.storage = storage }
  // Contract: one active Store/writer per directory; no cross-process lock.
  static async open(root: string) {
    const storage = new JsonlStorage(root)
    const store = new SessionStore(storage)
    for (const { header, entries } of await storage.loadAll()) {
      store.sessions.set(header.id, { header, entries, lock: new Mutex(), poisoned: false })
    }
    return store
  }
  private get(id: string): Stored {
    const session = this.sessions.get(id)
    if (!session) throw new Error('Unknown session')
    return session
  }
  private async createFrom(entries: Entry[], parent?: Header['parent']) {
    const header: Header = { kind: 'session', version: 1, id: randomUUID(), ...(parent ? { parent } : {}) }
    await this.storage.create(header, entries)
    this.sessions.set(header.id, { header, entries, lock: new Mutex(), poisoned: false })
    return header.id
  }
  create() { return this.createFrom([]) }
  ids() { return [...this.sessions.keys()] }
  private exclusive<T>(id: string, work: (s: Stored) => Promise<T>) {
    const s = this.get(id)
    return s.lock.run(async () => {
      if (s.poisoned) throw new Error('Write outcome uncertain; reopen and inspect the log')
      return work(s)
    })
  }
  private async commit(s: Stored, event: SessionEvent): Promise<Entry> {
    const entry: Entry = { ...parseEvent(event), seq: s.entries.length + 1, ts: Date.now() }
    replay([...s.entries, entry]) // validate transition before writing
    try { await this.storage.append(s.header.id, entry) }
    catch (error) { s.poisoned = true; throw error }
    s.entries.push(entry) // publish only after persistence succeeds
    return structuredClone(entry)
  }
  append(id: string, event: SessionEvent) {
    const safe = parseEvent(event) // copy before queuing
    return this.exclusive(id, s => this.commit(s, safe))
  }
  snapshot(id: string) {
    return this.exclusive(id, async s => ({ header: structuredClone(s.header), entries: structuredClone(s.entries), ...replay(s.entries) }))
  }
  checkpoint(id: string, label: string) { return this.append(id, { type: 'checkpoint', label }) }
  fork(id: string, through?: number) {
    return this.exclusive(id, async s => {
      const seq = through ?? s.entries.length
      if (!Number.isSafeInteger(seq) || seq < 0 || seq > s.entries.length) throw new Error('Invalid branch point')
      const prefix = structuredClone(s.entries.slice(0, seq))
      if (replay(prefix).phase !== 'idle') throw new Error('Branch requires completed turn')
      return this.createFrom(prefix, { id, through: seq })
    })
  }
  // Explicit operator decision: acknowledge an uncertain tool outcome without rerunning it.
  resolveUnknown(id: string, note: string) {
    return this.exclusive(id, async s => {
      if (!note.trim()) throw new Error('Recovery note required')
      const call = replay(s.entries).pending[0]
      if (!call) throw new Error('No pending tool')
      return this.commit(s, { type: 'tool-result', toolCallId: call.id, name: call.name, content: note, outcome: 'unknown' })
    })
  }
  // Lock the whole request, not just writes. Callbacks must not reenter this session's Store APIs.
  run(id: string, input: string | undefined, model: Model, execute: Execute, options: { maxSteps?: number; onDelta?: (text: string) => void; systemPrompt?: string; signal?: AbortSignal } = {}) {
    const { maxSteps = 8, onDelta, signal, systemPrompt = 'You are a helpful assistant.' } = options
    return this.exclusive(id, async s => {
      signal?.throwIfAborted()
      if (!Number.isSafeInteger(maxSteps) || maxSteps < 1) throw new Error('Invalid maxSteps')
      if (input !== undefined) await this.commit(s, { type: 'user', text: input })
      else if (replay(s.entries).phase !== 'model') throw new Error('Resume requires model phase; inspect pending tools first')
      for (let step = 0; step < maxSteps; step++) {
        signal?.throwIfAborted()
        const state = replay(s.entries)
        if (state.phase !== 'model') throw new Error('Cannot invoke model with pending tools')
        let text = ''
        const calls: ToolCall[] = []
        for await (const chunk of model([{ role: 'system', content: systemPrompt }, ...state.messages])) {
          if (chunk.type === 'text') { text += chunk.text; onDelta?.(chunk.text) }
          else calls.push(structuredClone(chunk.call))
        }
        signal?.throwIfAborted()
        await this.commit(s, { type: 'assistant', text, toolCalls: calls })
        if (!calls.length) return text
        for (const call of calls) {
          signal?.throwIfAborted()
          const content = await execute(structuredClone(call))
          // An interrupted tool may have side effects. Keep its call pending for explicit recovery.
          signal?.throwIfAborted()
          await this.commit(s, { type: 'tool-result', toolCallId: call.id, name: call.name, content })
        }
      }
      throw new Error('Step limit reached; session can resume from model phase')
    })
  }
}
