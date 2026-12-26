export const name = 'stock-research'
export const inject = ['finance']
export function apply(ctx) {
  ctx.research = ticker => {
    const { revenue, previousRevenue } = ctx.finance.lookup(ticker)
    return { ticker, growthPercent: (revenue - previousRevenue) * 100 / previousRevenue }
  }
}
