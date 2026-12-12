import { describe, it, expect } from 'vitest'
import { CASH_RULES, SynthesisSchema, TRADE_DECISION_RULES, buildPerformanceSection, finaliseSynthesis, synthesizerWording, watchlistSection } from './synthesizer'
import type { RealReturnMetrics } from '@/lib/returnMetrics'

describe('synthesizerWording (specs/030)', () => {
  const full = { islamic: true, business: true, financial: true, stocks_only: true }

  it('full config: Shariah-compliant stocks and Shariah-certified ETFs, treated alike, with both caps', () => {
    const w = synthesizerWording(full)
    expect(w.newPortfolioRules).toContain('Shariah-compliant positions (individual common stocks and ETFs)')
    expect(w.newPortfolioRules).toContain('Shariah-certified ETFs (SPUS')
    expect(w.newPortfolioRules).toContain("no single company's stock may exceed 20% and no single ETF may exceed 50%")
    expect(w.newHoldingsLine).toContain('otherwise non-compliant should be given 0%')
    expect(w.tickerRules).toContain('individual common stocks or ETFs')
    expect(w.tickerRules).toContain('Never use bonds, preferred shares')
  })

  it('Islamic off drops the Shariah wording; ETFs are still treated like stocks', () => {
    const w = synthesizerWording({ islamic: false, business: false, financial: false, stocks_only: true })
    expect(w.newPortfolioRules).not.toContain('Shariah')
    expect(w.newHoldingsLine).not.toContain('Shariah')
    expect(w.newPortfolioRules).toContain('ETFs are treated like any other position')
  })

  it('stocks-only off allows any security type except bonds and preferreds', () => {
    const w = synthesizerWording({ islamic: false, business: false, financial: false, stocks_only: false })
    expect(w.tickerRules).toContain('or a listed ETF')
    expect(w.newPortfolioRules).toContain('No bonds or preferred shares')
  })
})

describe('trade decision (daily runs)', () => {
  const base = { summary_text: 's', conflict_notes: '', target_allocation: [{ ticker: 'AAPL', target_pct: 100, rationale: '' }] }
  it('defaults to rebalance and passes hold + reason through', () => {
    const d = SynthesisSchema.parse(base)
    expect(finaliseSynthesis(d)).toMatchObject({ trade_decision: 'rebalance', decision_reason: '' })
    const h = SynthesisSchema.parse({ ...base, trade_decision: 'hold', decision_reason: 'Nothing changed.' })
    expect(finaliseSynthesis(h)).toMatchObject({ trade_decision: 'hold', decision_reason: 'Nothing changed.' })
    expect(SynthesisSchema.safeParse({ ...base, trade_decision: 'sell_all' }).success).toBe(false)
  })
  it('tells the model to hold unless there is a material reason', () => {
    expect(TRADE_DECISION_RULES).toContain('Choose "hold"')
    expect(TRADE_DECISION_RULES).toContain('NOT a reason to trade')
  })
})

describe('synthesizer output with explicit cash (specs/031)', () => {
  const base = { summary_text: 's', conflict_notes: '' }

  it('cash_target_pct defaults to 0 and stocks + cash must sum to ~100', () => {
    const ok = SynthesisSchema.safeParse({ ...base, target_allocation: [{ ticker: 'AAPL', target_pct: 100, rationale: '' }] })
    expect(ok.success && ok.data.cash_target_pct).toBe(0)
    expect(SynthesisSchema.safeParse({ ...base, cash_target_pct: 30, target_allocation: [{ ticker: 'AAPL', target_pct: 70, rationale: '' }] }).success).toBe(true)
    expect(SynthesisSchema.safeParse({ ...base, cash_target_pct: 50, target_allocation: [{ ticker: 'AAPL', target_pct: 70, rationale: '' }] }).success).toBe(false)
    expect(SynthesisSchema.safeParse({ ...base, cash_target_pct: 120, target_allocation: [] }).success).toBe(false)
  })

  it('converts reserved words into cash and normalises stocks + cash to 100', () => {
    const parsed = SynthesisSchema.parse({
      ...base,
      cash_target_pct: 10,
      target_allocation: [
        { ticker: 'AAPL', target_pct: 50, rationale: '' },
        { ticker: 'MSFT', target_pct: 30, rationale: '' },
        { ticker: 'CASH', target_pct: 15, rationale: 'hold dry powder' },
      ],
    })
    const out = finaliseSynthesis(parsed) // total 105
    expect(out.target_allocation.map(a => a.ticker)).toEqual(['AAPL', 'MSFT'])
    expect(out.cash_converted).toEqual(['CASH'])
    expect(out.cash_target_pct).toBeCloseTo((25 * 100) / 105, 6)
    expect(out.target_allocation.reduce((s, a) => s + a.target_pct, 0) + (out.cash_target_pct ?? 0)).toBeCloseTo(100, 9)
  })
})

describe('buildPerformanceSection (specs/031)', () => {
  const ok: RealReturnMetrics = {
    version: 1, status: 'ok', reason: null, window: 'programme_start', start_date: '2026-10-01', end_date: '2026-11-20',
    days: 50, method: 'profit_loss_pct', period_return_pct: 0.5, annualised_return_pct: null, basis: 'period',
    target_pct: 10, target_horizon: 'annual', target_annual_pct: 10, target_period_pct: 1.31, gap_pct: -0.81,
  }

  it('shows the real period, return, prorated target and gap', () => {
    const text = buildPerformanceSection(ok)
    expect(text).toContain('PERFORMANCE VS TARGET')
    expect(text).toContain('2026-10-01 to 2026-11-20 (50 days, since the programme started)')
    expect(text).toContain('+0.50%')
    expect(text).toContain('prorated from 10.00% a year')
    expect(text).toContain('-0.81% (behind target')
    expect(text).toContain('do NOT chase short-term moves')
    expect(text).not.toContain('MUST address this gap')
  })

  it('shows the annualised comparison from 60 days', () => {
    const text = buildPerformanceSection({ ...ok, days: 90, basis: 'annualised', annualised_return_pct: 14, target_period_pct: null, gap_pct: 4 })
    expect(text).toContain('Annualised (compounded): +14.00%')
    expect(text).toContain('ahead of target')
  })

  it('with insufficient history: no gap, focus on the target mix', () => {
    const text = buildPerformanceSection({ ...ok, status: 'insufficient_history', reason: 'Only 9 days of account history (minimum 21).', period_return_pct: null, gap_pct: null, basis: null })
    expect(text).toContain('Insufficient history')
    expect(text).toContain('Do NOT claim')
    expect(text).toContain('building / maintaining the target mix')
    expect(text).not.toContain('MUST address this gap')
  })

  it('labels per-holding momentum as an input, not the verdict', () => {
    const text = buildPerformanceSection(ok, { rows: [{ ticker: 'AAPL', return_pct: -3, weight_pct: 40 }], coverage_pct: 100 })
    expect(text).toContain('NOT the performance verdict')
    expect(text).toContain('AAPL: -3.00%')
  })

  it('cash rules say cash is never a ticker', () => {
    expect(CASH_RULES).toContain('NEVER as a ticker')
    expect(CASH_RULES).toContain('CASH is also a real bank stock')
  })
})

describe('watchlistSection', () => {
  it('is empty without a watchlist', () => {
    expect(watchlistSection([])).toBe('')
  })
  it('lists the watchlist and asks for a verdict on each stock', () => {
    const s = watchlistSection(['AMD', 'ASML'])
    expect(s).toContain('AMD, ASML')
    expect(s).toMatch(/do not count toward the limit/)
    expect(s).toMatch(/whether it was included and the investment reason/)
    // Judged on merit only — the real screening verdict comes from code, never the model's guess
    expect(s).toMatch(/INVESTMENT MERIT ONLY/)
    expect(s).toMatch(/Do NOT guess whether a watchlist stock passes or fails/)
  })
})
