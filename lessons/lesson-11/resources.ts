import type { Cleanup } from './types.ts'
export type EffectSetup = (signal: AbortSignal) => Cleanup | void | null | PromiseLike<Cleanup | void | null>
export type Disposable = (() => Promise<void>) & PromiseLike<() => Promise<void>> & { readonly ready: Promise<void>; readonly label: string }
export type ResourceIssue = { phase: 'acquire' | 'cleanup' | 'task'; label: string; error: unknown }

// Identity is the registration, not the cleanup function. Removal releases the entry.
export class DisposableList<T> {
  private id = 0
  private entries = new Map<number, T>()
  get size() { return this.entries.size }
  push(value: T) { const id = ++this.id; this.entries.set(id, value); return () => { this.entries.delete(id) } }
  reverseSnapshot(): T[] { return [...this.entries.values()].reverse() }
}

export class ResourceScope {
  private controller = new AbortController()
  readonly signal = this.controller.signal
  private list = new DisposableList<() => Promise<void>>()
  private pending = new Set<Promise<void>>()
  private acquisitionErrors: unknown[] = []
  private cleanupErrors: unknown[] = []
  private closing = false
  private releaseTask?: Promise<void>
  private reporter: (issue: ResourceIssue) => void
  readonly diagnosticErrors: unknown[] = []
  constructor(report: (issue: ResourceIssue) => void = () => {}) { this.reporter = report }
  private report(issue: ResourceIssue) { try { this.reporter(issue) } catch (e) { this.diagnosticErrors.push(e) } }
  get size() { return this.list.size }
  abort(reason: unknown = new DOMException('activation invalidated', 'AbortError')) { this.controller.abort(reason) }
  effect(setup: EffectSetup, label = 'anonymous'): Disposable {
    if (this.closing || this.signal.aborted) throw new Error('inactive resource scope')
    return this.register(setup, label)
  }
  // Internal setup-return cleanup: even if cancellation arrived, ownership must be recorded.
  track(cleanup: Cleanup, label = 'plugin cleanup'): Disposable {
    if (this.closing) throw new Error('resource scope closing')
    return this.register(() => cleanup, label)
  }
  private register(setup: EffectSetup, label: string): Disposable {
    let cleanup: Cleanup | undefined, settled = false, failed = false
    let resolveReady!: () => void, rejectReady!: (reason: unknown) => void
    const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
    // Observe immediately, while preserving rejection for explicit await callers.
    this.pending.add(ready)
    void ready.then(() => this.pending.delete(ready), () => this.pending.delete(ready))
    let disposal: Promise<void> | undefined
    const off = (): Promise<void> => {
      if (disposal) return disposal
      let resolve!: () => void, reject!: (e: unknown) => void
      disposal = new Promise<void>((res, rej) => { resolve = res; reject = rej })
      void disposal.catch(() => {})
      const finish = () => { remove(); cleanup = undefined; resolve() }
      const fail = (error: unknown) => { remove(); cleanup = undefined; this.cleanupErrors.push(error); this.report({ phase: 'cleanup', label, error }); reject(error) }
      const run = () => {
        if (failed || !cleanup) { finish(); return }
        try { Promise.resolve(cleanup()).then(finish, fail) } catch (e) { fail(e) }
      }
      // Sync cleanup starts immediately; pending acquisition must first settle.
      if (settled) run(); else void ready.then(run, run)
      return disposal
    }
    const remove = this.list.push(off) // reserve before setup
    const handle = Object.assign(off, { ready, label, then: <T1 = () => Promise<void>, T2 = never>(
      ok?: ((value: () => Promise<void>) => T1 | PromiseLike<T1>) | null,
      bad?: ((reason: any) => T2 | PromiseLike<T2>) | null,
    ) => ready.then(() => () => off()).then(ok, bad) }) satisfies Disposable
    const accept = (value: Cleanup | void | null) => {
      if (value != null && typeof value !== 'function') throw new TypeError('invalid effect result')
      cleanup = value ?? undefined; settled = true; resolveReady()
    }
    const acquisitionFailed = (error: unknown, asynchronous: boolean) => {
      failed = true; settled = true; remove(); rejectReady(error)
      if (asynchronous) { this.acquisitionErrors.push(error); this.report({ phase: 'acquire', label, error }) }
    }
    try {
      const result = setup(this.signal)
      if (result != null && (typeof result === 'object' || typeof result === 'function') && typeof (result as PromiseLike<unknown>).then === 'function') {
        void Promise.resolve(result).then(accept).catch(e => acquisitionFailed(e, true))
      } else accept(result as Cleanup | void | null)
    } catch (e) { acquisitionFailed(e, false); throw e }
    return handle
  }
  // Long-running work is NOT an acquisition barrier. It is cancelled and joined on disposal.
  spawn(work: (signal: AbortSignal) => void | PromiseLike<void>, label = 'task') {
    const controller = new AbortController()
    const signal = AbortSignal.any([this.signal, controller.signal])
    let done!: Promise<void>
    const dispose = this.effect(() => {
      done = Promise.resolve().then(() => { signal.throwIfAborted(); return work(signal) })
      void done.catch(error => { if (!isCancellation(error, signal)) this.report({ phase: 'task', label, error }) })
      return async () => {
        controller.abort(new DOMException('task disposed', 'AbortError'))
        await Promise.allSettled([done])
      }
    }, label)
    return { done, dispose, signal }
  }
  // Only the activation barrier uses this. Active-time failures are reported separately.
  async waitReady(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending])
    if (this.acquisitionErrors.length) throw this.acquisitionErrors[0]
  }
  release(): Promise<void> {
    if (this.releaseTask) return this.releaseTask
    this.closing = true
    // Install the shared task before dispatching abort (abort listeners run synchronously).
    this.releaseTask = Promise.resolve().then(async () => {
      for (const dispose of this.list.reverseSnapshot()) {
        try { await dispose() } catch { /* recorded by the individual handle */ }
      }
      if (this.cleanupErrors.length) throw new AggregateError([...this.cleanupErrors], 'cleanup failed')
    })
    this.abort()
    return this.releaseTask
  }
}

export function isCancellation(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted && (error === signal.reason || (error instanceof Error && error.cause === signal.reason))
}

// Deadline helper: the caller must close it even on failure. No Promise.race that loses ownership.
export function deadline(ms: number, parent?: AbortSignal) {
  if (!Number.isFinite(ms) || ms < 0 || ms > 2_147_483_647) throw new RangeError('invalid timeout')
  const controller = new AbortController()
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal
  const timer = setTimeout(() => controller.abort(new DOMException('deadline exceeded', 'TimeoutError')), ms)
  return { signal, close: () => clearTimeout(timer) }
}
// For ordinary operations, not resource acquisition that returns an owned handle.
// Wait for actual completion even if the operation ignores abort.
export async function withTimeout<T>(ms: number, work: (signal: AbortSignal) => T | PromiseLike<T>, parent?: AbortSignal): Promise<T> {
  const d = deadline(ms, parent)
  try { d.signal.throwIfAborted(); const value = await work(d.signal); d.signal.throwIfAborted(); return value }
  finally { d.close() }
}
