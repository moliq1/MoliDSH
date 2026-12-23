export type Middleware<C,R> = (ctx: C, next: () => Promise<R>) => R | Promise<R>
// 每次 dispatch 都有自己的 index，多个并发调用不会共享游标。
export async function compose<C,R>(hooks: readonly Middleware<C,R>[], ctx: C, terminal: () => R | Promise<R>): Promise<R> {
  let index = -1
  async function dispatch(i: number): Promise<R> {
    if (i <= index) throw new Error('next() called twice')
    index = i
    const hook = hooks[i]
    if (!hook) return terminal()
    return hook(ctx, () => dispatch(i + 1))
  }
  return dispatch(0)
}
