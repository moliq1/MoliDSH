export const name = 'financial-data'
export function apply(ctx) {
  ctx.finance = {
    lookup(ticker) {
      if (ticker !== 'DEMO') throw Error('Unknown demo ticker')
      return { ticker, revenue: 120, previousRevenue: 100 }
    }
  }
}
