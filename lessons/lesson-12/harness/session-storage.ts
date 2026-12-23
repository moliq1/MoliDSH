import { open, readFile, link, unlink, readdir, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseEntry, replay } from './session-projection.ts'
import type { Entry, Header } from './session-types.ts'

const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
function parseHeader(raw: unknown): Header {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid header')
  const h = raw as Header
  if (h.kind !== 'session' || h.version !== 1 || typeof h.id !== 'string' || !validId.test(h.id)) throw new Error('Invalid header')
  if (h.parent !== undefined && (!h.parent || typeof h.parent.id !== 'string' || !validId.test(h.parent.id) || h.parent.id === h.id || !Number.isSafeInteger(h.parent.through) || h.parent.through < 0)) throw new Error('Invalid parent')
  return { kind: 'session', version: 1, id: h.id, ...(h.parent ? { parent: { id: h.parent.id, through: h.parent.through } } : {}) }
}
const line = (x: unknown) => JSON.stringify(x) + '\n'

export class JsonlStorage {
  readonly root: string
  constructor(root: string) { this.root = root }
  private path(id: string) {
    if (!validId.test(id)) throw new Error('Invalid session id')
    return join(this.root, `${id}.jsonl`)
  }
  async loadAll(): Promise<{ header: Header; entries: Entry[] }[]> {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    const result: { header: Header; entries: Entry[] }[] = []
    for (const file of (await readdir(this.root)).filter(f => f.endsWith('.jsonl')).sort()) {
      const id = file.slice(0, -6)
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(this.path(id)))
        if (!text.endsWith('\n')) throw new Error('Torn or unterminated last line')
        const lines = text.slice(0, -1).split('\n')
        const header = parseHeader(JSON.parse(lines[0]))
        if (header.id !== id) throw new Error('File/header ID mismatch')
        const entries = lines.slice(1).map(s => parseEntry(JSON.parse(s)))
        if (header.parent && header.parent.through > entries.length) throw new Error('Missing branch prefix')
        replay(entries)
        result.push({ header, entries })
      } catch (error) {
        throw new Error(`Cannot load ${file}: ${String(error)}`, { cause: error })
      }
    }
    return result
  }
  // Publish an initialized file only after writing and syncing it. Same filesystem.
  async create(header: Header, entries: readonly Entry[]) {
    const temp = join(this.root, `.${randomUUID()}.tmp`)
    const file = await open(temp, 'wx', 0o600)
    try {
      try {
        await file.writeFile(line(header) + entries.map(line).join(''), 'utf8')
        await file.sync()
      } finally { await file.close() }
      await link(temp, this.path(header.id)) // fails rather than overwriting
    } finally { await unlink(temp).catch(() => {}) }
  }
  async append(id: string, entry: Entry) {
    // r+ avoids silently recreating a missing log; the owner is the sole writer.
    const file = await open(this.path(id), 'r+')
    try {
      const size = (await file.stat()).size
      const bytes = Buffer.from(line(entry), 'utf8')
      let offset = 0
      while (offset < bytes.length) {
        const { bytesWritten } = await file.write(bytes, offset, bytes.length - offset, size + offset)
        if (!bytesWritten) throw new Error('Short write')
        offset += bytesWritten
      }
      await file.sync()
    } finally { await file.close() }
  }
}
