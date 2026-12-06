/**
 * My Assistant — "why (not) this stock?" trace (specs/033 follow-up). Pure: takes one stored recommendation row and a
 * ticker and returns what the analysis did with that stock: whether it was considered at all, what each agent said
 * about it, the Shariah screen verdict, whether a proposed ticker was removed as invalid, and the final decision.
 * Everything here is read from the stored run — no new analysis is run.
 */

const AGENT_LABELS: Record<string, string> = {
  macroeconomics: 'Macroeconomics',
  fed_rates: 'Fed & rates',
  geopolitics: 'Geopolitics',
  sentiment: 'Sentiment',
  fundamentals: 'Fundamentals',
  technical_analysis: 'Technical analysis',
  sector_analysis: 'Sector analysis',
}

const SNIPPET_CHARS = 320
const MAX_SNIPPETS = 2

export interface StockSelection {
  /** Tickers the per-stock agents researched: current holdings, or the starter list for a new portfolio. */
  universe: string[]
  is_new_portfolio: boolean
  /** Watchlist stocks the run added to the research list (not held). */
  watchlist: string[]
  /** Stocks the synthesizer proposed before validation and screening. */
  proposed: string[]
  /** Proposed tickers removed because Alpaca / Polygon could not confirm a tradeable asset. */
  stripped: string[]
}

export interface StockTrace {
  run_at: string | null
  /** True when the run looked at this stock in any way (researched, proposed, screened, held or mentioned). */
  considered: boolean
  held_at_run: boolean
  /** Only for runs saved after this feature (older runs do not record it). */
  in_research_list: boolean | null
  on_watchlist: boolean | null
  proposed_by_synthesizer: boolean | null
  removed_as_not_tradeable: boolean | null
  shariah: { verdict: string; reasons: string[]; reviewer_reason: string | null } | null
  final: { in_allocation: boolean; target_pct: number | null; rationale: string | null; action: string | null; action_note: string | null }
  agent_mentions: Array<{ agent: string; stance: string | null; confidence: string | null; snippets: string[] }>
  summary_mentions: string[]
}

type Row = Record<string, unknown>
const obj = (v: unknown): Row | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const strList = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string')

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Sentences of `text` that mention the ticker (exact, as a word) or the company name (case-insensitive). Pure. */
export function mentionSnippets(text: string | null, ticker: string, name: string | null, max = MAX_SNIPPETS): string[] {
  if (!text) return []
  const tickerRe = new RegExp(`(^|[^A-Za-z0-9])\\$?${escapeRe(ticker)}(?![A-Za-z0-9])`)
  // First distinctive word of the company name, e.g. "Apple" from "Apple Inc." (skip very short words)
  const nameWord = name?.split(/[\s,.]+/).find(w => w.length >= 4) ?? null
  const nameRe = nameWord ? new RegExp(`\\b${escapeRe(nameWord)}\\b`, 'i') : null
  const sentences = text.split(/(?<=[.!?])\s+|\n+/)
  const out: string[] = []
  for (const s of sentences) {
    if (tickerRe.test(s) || (nameRe && nameRe.test(s))) {
      const t = s.trim()
      out.push(t.length > SNIPPET_CHARS ? `${t.slice(0, SNIPPET_CHARS - 1)}…` : t)
      if (out.length >= max) break
    }
  }
  return out
}

/** Reads the selection trace stored by newer runs (agent_outputs.selection); null for older runs. Pure. */
export function readSelection(rec: Row): StockSelection | null {
  const sel = obj(obj(rec.agent_outputs)?.selection)
  if (!sel) return null
  return {
    universe: strList(sel.universe),
    is_new_portfolio: sel.is_new_portfolio === true,
    watchlist: strList(sel.watchlist),
    proposed: strList(sel.proposed),
    stripped: strList(sel.stripped),
  }
}

/** What one stored run did with `ticker` (upper-case symbol). Pure. */
export function traceStock(rec: Row, tickerIn: string): StockTrace {
  const ticker = tickerIn.trim().toUpperCase()
  const outputs = obj(rec.agent_outputs) ?? {}
  const selection = readSelection(rec)

  const snapshot = obj(rec.portfolio_snapshot)
  const heldRow = arr(snapshot?.holdings).map(obj).find(h => h && String(h.ticker).toUpperCase() === ticker) ?? null

  const review = obj(outputs.shariah_review) ?? obj(rec.shariah_screening)
  const screened = arr(review?.tickers).map(obj).find(t => t && String(t.ticker).toUpperCase() === ticker) ?? null
  const excluded = arr(review?.excluded).map(obj).find(t => t && String(t.ticker).toUpperCase() === ticker) ?? null
  const name = str(screened?.name) ?? str(heldRow?.company_name)

  const allocation = arr(rec.target_allocation).map(obj).find(a => a && String(a.ticker).toUpperCase() === ticker) ?? null
  const action = arr(rec.action_list).map(obj).find(a => a && String(a.ticker).toUpperCase() === ticker) ?? null

  const agent_mentions: StockTrace['agent_mentions'] = []
  for (const [key, label] of Object.entries(AGENT_LABELS)) {
    const out = obj(outputs[key])
    const snippets = mentionSnippets(str(out?.analysis), ticker, name)
    if (snippets.length) agent_mentions.push({ agent: label, stance: str(out?.stance), confidence: str(out?.confidence), snippets })
  }
  const summary_mentions = [
    ...mentionSnippets(str(rec.summary_text), ticker, name),
    ...mentionSnippets(str(rec.conflict_notes), ticker, name, 1),
  ]

  const shariah = screened || excluded
    ? {
        verdict: str(screened?.verdict) ?? 'non_compliant',
        reasons: strList(screened?.reasons ?? excluded?.reasons).slice(0, 4),
        reviewer_reason: str(screened?.reviewer_reason),
      }
    : null

  const in_research_list = selection ? selection.universe.includes(ticker) || selection.watchlist.includes(ticker) : null
  const on_watchlist = selection ? selection.watchlist.includes(ticker) : null
  const proposed_by_synthesizer = selection ? selection.proposed.includes(ticker) : null
  const removed_as_not_tradeable = selection ? selection.stripped.includes(ticker) : null
  const targetPct = typeof allocation?.target_pct === 'number' ? allocation.target_pct : null

  return {
    run_at: str(rec.run_at),
    considered: Boolean(
      heldRow || screened || excluded || allocation || action || agent_mentions.length || summary_mentions.length
      || in_research_list || on_watchlist || proposed_by_synthesizer || removed_as_not_tradeable,
    ),
    held_at_run: Boolean(heldRow),
    in_research_list,
    on_watchlist,
    proposed_by_synthesizer,
    removed_as_not_tradeable,
    shariah,
    final: {
      in_allocation: targetPct !== null && targetPct > 0,
      target_pct: targetPct,
      rationale: str(allocation?.rationale)?.slice(0, 400) ?? null,
      action: str(action?.action),
      action_note: str(action?.note),
    },
    agent_mentions,
    summary_mentions,
  }
}
