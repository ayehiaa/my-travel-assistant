import { describe, it, expect } from 'vitest'
import { buildStocksChecked } from './stocksChecked'

const rec = {
  portfolio_snapshot: { holdings: [
    { ticker: 'MSFT', company_name: 'Microsoft Corporation', total_value_usd: 5000 },
    { ticker: 'KO', company_name: 'Coca-Cola Co', total_value_usd: 2000 },
  ] },
  target_allocation: [
    { ticker: 'MSFT', target_pct: 40, rationale: 'Core holding.' },
    { ticker: 'AMD', target_pct: 15, rationale: 'Watchlist stock with strong momentum.' },
  ],
  agent_outputs: {
    shariah_review: {
      tickers: [
        { ticker: 'MSFT', name: 'Microsoft Corp', verdict: 'compliant', reasons: [] },
        { ticker: 'AMD', name: 'Advanced Micro Devices', verdict: 'compliant', reasons: [] },
        { ticker: 'KO', name: 'Coca-Cola', verdict: 'compliant', reasons: [] },
        { ticker: 'NVDA', name: 'NVIDIA', verdict: 'compliant', reasons: ['ok'], reviewer_reason: 'fine' },
        { ticker: 'JPM', name: 'JPMorgan', verdict: 'non_compliant', reasons: ['Conventional banking'] },
      ],
      excluded: [{ ticker: 'JPM', reasons: ['Conventional banking'] }],
    },
    selection: { universe: ['MSFT', 'KO'], is_new_portfolio: false, watchlist: ['AMD', 'NVDA'], proposed: ['MSFT', 'AMD', 'JPM', 'FAKE'], stripped: ['FAKE'] },
  },
}

describe('buildStocksChecked', () => {
  it('lists every stock with where it came from and what happened, picked first', () => {
    const rows = buildStocksChecked(rec)
    expect(rows.map(r => [r.ticker, r.outcome])).toEqual([
      ['MSFT', 'picked'], ['AMD', 'picked'], ['KO', 'sold'], ['NVDA', 'not_picked'], ['JPM', 'failed_screening'], ['FAKE', 'not_tradeable'],
    ])
    const by = Object.fromEntries(rows.map(r => [r.ticker, r]))
    expect(by.MSFT.sources).toEqual(['held'])
    expect(by.AMD.sources).toEqual(['watchlist'])
    expect(by.JPM).toMatchObject({ sources: ['ai_idea'], detail: 'Conventional banking' })
    expect(by.AMD.target_pct).toBe(15)
    expect(by.NVDA.detail).toMatch(/Passed screening/)
  })

  it('marks starter-list stocks for a new portfolio', () => {
    const rows = buildStocksChecked({
      target_allocation: [{ ticker: 'AAPL', target_pct: 20 }],
      agent_outputs: { selection: { universe: ['AAPL', 'LIN'], is_new_portfolio: true, watchlist: [], proposed: ['AAPL'], stripped: [] } },
    })
    expect(rows.find(r => r.ticker === 'LIN')).toMatchObject({ sources: ['starter'], outcome: 'not_picked' })
  })

  it('still works for older runs without a selection trace', () => {
    const old = { ...rec, agent_outputs: { shariah_review: rec.agent_outputs.shariah_review } }
    const rows = buildStocksChecked(old)
    expect(rows.find(r => r.ticker === 'MSFT')?.outcome).toBe('picked')
    expect(rows.some(r => r.ticker === 'FAKE')).toBe(false)
  })
})
