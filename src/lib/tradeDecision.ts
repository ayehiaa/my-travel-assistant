/**
 * The synthesizer's daily trade / hold decision. Pure — no I/O.
 *
 * Runs happen every trading day; on most days the right answer is to leave the portfolio alone. When the synthesizer
 * decides to "hold", the run keeps the CURRENT weights as its target, and every action becomes a hold — except a sell
 * that screening forces (a holding that fails screening is still sold).
 */
import type { ActionItem, PortfolioSnapshot, TargetAllocationItem } from '@/types/database'

export type TradeDecision = 'rebalance' | 'hold'

export interface StoredTradeDecision {
  decision: TradeDecision
  reason: string
}

const r2 = (v: number) => Math.round(v * 100) / 100

/** The account's current weights as a target allocation (stocks + ETFs) plus the current cash share. */
export function currentAllocation(snapshot: Pick<PortfolioSnapshot, 'holdings' | 'cash_usd'>): {
  allocation: TargetAllocationItem[]
  cash_target_pct: number
} {
  const holdings = snapshot.holdings.filter(h => h.total_value_usd > 0)
  const total = holdings.reduce((s, h) => s + h.total_value_usd, 0) + Math.max(0, snapshot.cash_usd)
  if (!(total > 0)) return { allocation: [], cash_target_pct: 100 }
  return {
    allocation: holdings.map(h => ({
      ticker:     h.ticker,
      target_pct: (h.total_value_usd / total) * 100,
      rationale:  'Held — no change today',
    })),
    cash_target_pct: (Math.max(0, snapshot.cash_usd) / total) * 100,
  }
}

/**
 * Hold day: every action becomes a hold at its current weight, except the sells of `forcedSellTickers`
 * (holdings that failed screening), which are kept as they are.
 */
export function holdActionList(actions: ActionItem[], forcedSellTickers: readonly string[]): ActionItem[] {
  const forced = new Set(forcedSellTickers)
  return actions.map(a => (a.action === 'sell' && forced.has(a.ticker)
    ? a
    : { ...a, action: 'hold' as const, target_pct: r2(a.current_pct), delta_usd: 0, note: undefined }))
}

/** The decision a run should act on: a new portfolio always rebalances. */
export function effectiveTradeDecision(decision: TradeDecision | undefined, isNewPortfolio: boolean): TradeDecision {
  return isNewPortfolio ? 'rebalance' : decision ?? 'rebalance'
}

/** The stored decision (agent_outputs.trade_decision), or null for runs saved before it existed. */
export function readTradeDecision(rec: { agent_outputs?: unknown } | null | undefined): StoredTradeDecision | null {
  const outputs = rec?.agent_outputs
  if (!outputs || typeof outputs !== 'object') return null
  const d = (outputs as Record<string, unknown>).trade_decision
  if (!d || typeof d !== 'object') return null
  const { decision, reason } = d as Record<string, unknown>
  if (decision !== 'rebalance' && decision !== 'hold') return null
  return { decision, reason: typeof reason === 'string' ? reason : '' }
}

/** True when the action list has nothing to buy or sell. */
export function hasNoTrades(actions: ActionItem[] | null | undefined): boolean {
  return (actions ?? []).every(a => a.action === 'hold')
}
