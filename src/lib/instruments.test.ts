import { describe, it, expect } from 'vitest'
import { isAllowedInstrument, isFundType, isShariahCertifiedFund, positionCapPct, MAX_FUND_WEIGHT_PCT, MAX_STOCK_WEIGHT_PCT } from './instruments'
import { capAllocation } from './allocationUtils'

describe('instruments', () => {
  it('treats common stocks and ETFs / funds alike; other security types are not held', () => {
    for (const t of ['CS', 'cs', 'ETF', 'ETV', 'FUND']) expect(isAllowedInstrument(t)).toBe(true)
    for (const t of ['PFD', 'WARRANT', 'RIGHT', 'ETN', 'BOND', '', null, undefined]) expect(isAllowedInstrument(t)).toBe(false)
    expect(isFundType('ETF')).toBe(true)
    expect(isFundType('CS')).toBe(false)
  })

  it('knows the Shariah-certified funds (case-insensitive) and nothing else', () => {
    expect(isShariahCertifiedFund('spus')).toBe(true)
    expect(isShariahCertifiedFund('HLAL')).toBe(true)
    expect(isShariahCertifiedFund('VOO')).toBe(false)
  })

  it('caps funds at 50% and stocks at the stock limit (a higher user limit still applies to funds)', () => {
    expect(positionCapPct(false)).toBe(MAX_STOCK_WEIGHT_PCT)
    expect(positionCapPct(true)).toBe(MAX_FUND_WEIGHT_PCT)
    expect(positionCapPct(true, 60)).toBe(60)
    expect(positionCapPct(false, 15)).toBe(15)
  })
})

describe('capAllocation with per-item caps', () => {
  it('caps each item at its own limit and spreads the excess to items under their cap', () => {
    const out = capAllocation(
      [{ t: 'F', target_pct: 70 }, { t: 'A', target_pct: 15 }, { t: 'B', target_pct: 15 }],
      a => (a.t === 'F' ? 50 : 30),
    )
    expect(out.map(o => Math.round(o.target_pct * 100) / 100)).toEqual([50, 25, 25])
  })
})
