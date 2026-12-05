import { describe, it, expect } from 'vitest'
import { mentionSnippets, readSelection, traceStock } from './stockTrace'

const rec = {
  run_at: '2026-12-01T15:30:00Z',
  portfolio_snapshot: { holdings: [{ ticker: 'MSFT', company_name: 'Microsoft Corporation', total_value_usd: 5000 }] },
  target_allocation: [{ ticker: 'MSFT', target_pct: 40, rationale: 'Core holding with strong cloud growth.' }],
  action_list: [{ ticker: 'NVDA', action: 'hold', note: 'Not Shariah-compliant — skipped' }],
  summary_text: 'We keep MSFT. Nvidia was considered but failed the debt screen. Cash stays at 18%.',
  conflict_notes: '',
  agent_outputs: {
    fundamentals: { analysis: 'NVDA has exceptional margins. MSFT is steady.', stance: 'bullish', confidence: 'high' },
    technical_analysis: { analysis: 'Momentum is strong across tech.', stance: 'neutral', confidence: 'medium' },
    shariah_review: {
      tickers: [{ ticker: 'NVDA', name: 'NVIDIA Corp', verdict: 'non_compliant', reasons: ['Interest-bearing debt above 30% of market cap'], reviewer_reason: null }],
      excluded: [{ ticker: 'NVDA', reasons: ['Interest-bearing debt above 30% of market cap'] }],
    },
    selection: { universe: ['MSFT'], is_new_portfolio: false, proposed: ['MSFT', 'NVDA', 'FAKE'], stripped: ['FAKE'] },
  },
}

describe('mentionSnippets', () => {
  it('finds sentences by ticker or company name, not substrings', () => {
    expect(mentionSnippets('NVDA rose. NVDAX is different. Nvidia guided up.', 'NVDA', 'NVIDIA Corp')).toEqual(['NVDA rose.', 'Nvidia guided up.'])
    expect(mentionSnippets('ARMOUR is unrelated.', 'ARM', null)).toEqual([])
    expect(mentionSnippets(null, 'X', null)).toEqual([])
  })
})

describe('traceStock', () => {
  it('explains a stock that was proposed but failed the Shariah screen', () => {
    const t = traceStock(rec, 'nvda')
    expect(t.considered).toBe(true)
    expect(t.held_at_run).toBe(false)
    expect(t.proposed_by_synthesizer).toBe(true)
    expect(t.in_research_list).toBe(false)
    expect(t.shariah?.verdict).toBe('non_compliant')
    expect(t.shariah?.reasons[0]).toMatch(/debt/)
    expect(t.final.in_allocation).toBe(false)
    expect(t.final.action_note).toMatch(/Shariah/)
    expect(t.agent_mentions).toEqual([{ agent: 'Fundamentals', stance: 'bullish', confidence: 'high', snippets: ['NVDA has exceptional margins.'] }])
    expect(t.summary_mentions).toEqual(['Nvidia was considered but failed the debt screen.'])
  })

  it('flags a proposed ticker removed as not tradeable', () => {
    expect(traceStock(rec, 'FAKE').removed_as_not_tradeable).toBe(true)
  })

  it('reports a stock the run never looked at', () => {
    const t = traceStock(rec, 'AAPL')
    expect(t.considered).toBe(false)
    expect(t.agent_mentions).toEqual([])
  })

  it('reports the final decision for a kept stock', () => {
    const t = traceStock(rec, 'MSFT')
    expect(t.final).toMatchObject({ in_allocation: true, target_pct: 40 })
    expect(t.held_at_run).toBe(true)
  })

  it('leaves selection fields null for runs saved before the trace existed', () => {
    const old = { ...rec, agent_outputs: { ...rec.agent_outputs, selection: undefined } }
    expect(readSelection(old)).toBeNull()
    expect(traceStock(old, 'NVDA').proposed_by_synthesizer).toBeNull()
  })
})
