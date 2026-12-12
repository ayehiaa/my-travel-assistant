import { describe, it, expect } from 'vitest'
import { currentAllocation, effectiveTradeDecision, hasNoTrades, holdActionList, readTradeDecision } from './tradeDecision'
import type { ActionItem } from '@/types/database'

const act = (ticker: string, action: ActionItem['action'], current_pct: number, target_pct: number, delta_usd: number, note?: string): ActionItem =>
  ({ ticker, action, current_pct, target_pct, current_usd: current_pct * 100, target_usd: target_pct * 100, delta_usd, ...(note ? { note } : {}) })

describe('trade decision', () => {
  it('builds the current weights (stocks + cash = 100)', () => {
    const r = currentAllocation({ holdings: [{ ticker: 'A', company_name: 'A', total_value_usd: 600 }, { ticker: 'B', company_name: 'B', total_value_usd: 300 }], cash_usd: 100 })
    expect(r.allocation.map(a => [a.ticker, a.target_pct])).toEqual([['A', 60], ['B', 30]])
    expect(r.cash_target_pct).toBe(10)
    expect(currentAllocation({ holdings: [], cash_usd: 0 })).toEqual({ allocation: [], cash_target_pct: 100 })
  })

  it('hold day: every action becomes a hold except forced screening sells', () => {
    const out = holdActionList([
      act('A', 'buy', 10, 12.5, 250),
      act('B', 'sell', 20, 19.9, -10),
      act('BANK', 'sell', 5, 0, -500, 'Not Shariah-compliant: Bank'),
    ], ['BANK'])
    expect(out.map(a => [a.ticker, a.action, a.delta_usd])).toEqual([['A', 'hold', 0], ['B', 'hold', 0], ['BANK', 'sell', -500]])
    expect(out[0].target_pct).toBe(10)
    expect(hasNoTrades(out)).toBe(false)
    expect(hasNoTrades(out.slice(0, 2))).toBe(true)
  })

  it('a new portfolio always rebalances; a missing decision means rebalance', () => {
    expect(effectiveTradeDecision('hold', true)).toBe('rebalance')
    expect(effectiveTradeDecision('hold', false)).toBe('hold')
    expect(effectiveTradeDecision(undefined, false)).toBe('rebalance')
  })

  it('reads the stored decision defensively', () => {
    expect(readTradeDecision({ agent_outputs: { trade_decision: { decision: 'hold', reason: 'Quiet day' } } })).toEqual({ decision: 'hold', reason: 'Quiet day' })
    expect(readTradeDecision({ agent_outputs: { trade_decision: { decision: 'yolo' } } })).toBeNull()
    expect(readTradeDecision({ agent_outputs: {} })).toBeNull()
    expect(readTradeDecision(null)).toBeNull()
  })
})
