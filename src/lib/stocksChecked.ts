/**
 * "Stocks checked" for one recommendation run: every stock the run looked at, why it was looked at and what happened
 * to it. Pure — reads only the stored recommendation row (runs saved before agent_outputs.selection existed show what
 * can still be derived: holdings, screened stocks and the final allocation).
 */
import { readSelection } from '@/lib/assistant/stockTrace'

export type StockSource = 'held' | 'starter' | 'watchlist' | 'ai_idea'
export type StockOutcome = 'picked' | 'sold' | 'not_picked' | 'failed_screening' | 'not_tradeable'

export interface StockCheckRow {
  ticker: string
  name: string | null
  sources: StockSource[]
  outcome: StockOutcome
  /** Target weight (% of the account) when picked. */
  target_pct: number | null
  /** One short reason: the screening failure, the rationale, or why it was removed. */
  detail: string | null
}

export const SOURCE_LABELS: Record<StockSource, string> = {
  held: 'Held',
  starter: 'Starter list',
  watchlist: 'Watchlist',
  ai_idea: 'AI idea',
}

export const OUTCOME_LABELS: Record<StockOutcome, string> = {
  picked: 'Picked',
  sold: 'Sold',
  not_picked: 'Not picked',
  failed_screening: 'Failed screening',
  not_tradeable: 'Not tradeable',
}

const OUTCOME_ORDER: StockOutcome[] = ['picked', 'sold', 'not_picked', 'failed_screening', 'not_tradeable']

type Row = Record<string, unknown>
const obj = (v: unknown): Row | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : null)
const arr = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Row => x !== null) : [])
const up = (v: unknown) => String(v ?? '').trim().toUpperCase()

/** Every stock one run looked at, grouped by outcome (picked first), then by ticker. Pure. */
export function buildStocksChecked(rec: Row): StockCheckRow[] {
  const outputs = obj(rec.agent_outputs) ?? {}
  const sel = readSelection(rec)
  const held = new Map(arr(obj(rec.portfolio_snapshot)?.holdings).map(h => [up(h.ticker), h]))
  const review = obj(outputs.shariah_review) ?? obj(rec.shariah_screening)
  const screened = new Map(arr(review?.tickers).map(t => [up(t.ticker), t]))
  const excluded = new Map(arr(review?.excluded).map(t => [up(t.ticker), t]))
  const allocation = new Map(arr(rec.target_allocation).map(a => [up(a.ticker), a]))

  const all = new Set<string>([
    ...held.keys(), ...screened.keys(), ...excluded.keys(), ...allocation.keys(),
    ...(sel ? [...sel.universe, ...sel.watchlist, ...sel.proposed, ...sel.stripped] : []),
  ].filter(Boolean))

  const rows: StockCheckRow[] = []
  for (const ticker of all) {
    const sources: StockSource[] = []
    if (held.has(ticker)) sources.push('held')
    if (sel?.is_new_portfolio && sel.universe.includes(ticker)) sources.push('starter')
    if (sel?.watchlist.includes(ticker)) sources.push('watchlist')
    // Not held, not on a list the run was given → the synthesizer came up with it
    if (sources.length === 0) sources.push('ai_idea')

    const s = screened.get(ticker)
    const x = excluded.get(ticker)
    const a = allocation.get(ticker)
    const target = typeof a?.target_pct === 'number' ? a.target_pct : null
    const reasons = (Array.isArray(s?.reasons) ? s.reasons : Array.isArray(x?.reasons) ? x.reasons : []) as unknown[]
    const firstReason = typeof reasons[0] === 'string' ? reasons[0] : null

    let outcome: StockOutcome
    let detail: string | null = null
    if (sel?.stripped.includes(ticker)) {
      outcome = 'not_tradeable'
      detail = 'Suggested, but Alpaca could not confirm a tradeable stock'
    } else if (x || s?.verdict === 'non_compliant') {
      outcome = 'failed_screening'
      detail = firstReason
    } else if (target !== null && target > 0) {
      outcome = 'picked'
      detail = typeof a?.rationale === 'string' ? a.rationale : null
    } else if (held.has(ticker)) {
      outcome = 'sold'
      detail = typeof a?.rationale === 'string' ? a.rationale : 'Target set to 0%'
    } else {
      outcome = 'not_picked'
      detail = typeof s?.reviewer_reason === 'string' && s.verdict === 'compliant' ? 'Passed screening; not chosen for the mix' : null
    }

    const name = (typeof s?.name === 'string' && s.name) || (typeof held.get(ticker)?.company_name === 'string' ? String(held.get(ticker)?.company_name) : null)
    rows.push({ ticker, name: name || null, sources, outcome, target_pct: outcome === 'picked' ? target : null, detail })
  }

  return rows.sort((p, q) => OUTCOME_ORDER.indexOf(p.outcome) - OUTCOME_ORDER.indexOf(q.outcome)
    || (q.target_pct ?? 0) - (p.target_pct ?? 0) || p.ticker.localeCompare(q.ticker))
}
