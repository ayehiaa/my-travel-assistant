/**
 * The ticker line shared by every agent's portfolio context.
 * For a brand-new portfolio (cash only) the tickers are starter candidates, not holdings.
 */
export function describeTickers(tickers: string[], isNewPortfolio?: boolean, watchlist: string[] = []): string {
  const watch = watchlist.length > 0
    ? `\nWatchlist (NOT held — the investor asked for these to be assessed every run as possible buys): ${watchlist.join(', ')}. ` +
      'Comment on each watchlist stock explicitly by ticker, including why it would or would not suit the portfolio.'
    : ''
  if (isNewPortfolio) {
    return (
      'New portfolio: the account holds only cash and no positions yet. ' +
      `Candidate stocks under consideration: ${tickers.join(', ')}. ` +
      'Assess them as potential first purchases, not existing positions.' + watch
    )
  }
  return `Holdings: ${tickers.join(', ')}` + watch
}

/** Every stock an agent should look at: holdings / candidates plus watchlist stocks (no duplicates). */
export function researchTickers(input: { holdings_tickers: string[]; watchlist_tickers?: string[] }): string[] {
  return Array.from(new Set([...input.holdings_tickers, ...(input.watchlist_tickers ?? [])]))
}
