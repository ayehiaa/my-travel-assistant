import { describe, it, expect } from 'vitest'
import { WATCHLIST_MAX, extraWatchlistTickers, normaliseWatchlist, readWatchlist } from './watchlist'

describe('normaliseWatchlist', () => {
  it('upper-cases, strips $ and duplicates, keeps class suffixes', () => {
    expect(normaliseWatchlist([' nvda', '$AMD', 'NVDA', 'brk.b', 'bf-b'])).toEqual({ tickers: ['NVDA', 'AMD', 'BRK.B', 'BF-B'], invalid: [] })
  })
  it('rejects things that are not tickers', () => {
    expect(normaliseWatchlist(['Apple Inc', '1234', 'TOOLONGX', ''])).toEqual({ tickers: [], invalid: ['Apple Inc', '1234', 'TOOLONGX'] })
  })
})

describe('readWatchlist', () => {
  it('reads the stored list and caps it', () => {
    const many = Array.from({ length: 20 }, (_, i) => `T${String.fromCharCode(65 + i)}`)
    expect(readWatchlist({ watchlist: many }).tickers).toHaveLength(WATCHLIST_MAX)
    expect(readWatchlist({ watchlist: ['msft'] })).toEqual({ tickers: ['MSFT'], migration_applied: true })
  })
  it('reports a missing column', () => {
    expect(readWatchlist({ user_id: 'x' })).toEqual({ tickers: [], migration_applied: false })
    expect(readWatchlist({ watchlist: null })).toEqual({ tickers: [], migration_applied: true })
  })
})

describe('extraWatchlistTickers', () => {
  it('skips stocks already researched', () => {
    expect(extraWatchlistTickers(['NVDA', 'MSFT'], ['MSFT', 'AAPL'])).toEqual(['NVDA'])
  })
})
