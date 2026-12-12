/**
 * Portfolio watchlist: stocks the user wants the analysis agents to assess on every run, even when not held.
 * Pure helpers — stored in portfolio_settings.watchlist (text[], migration 20261206_watchlist).
 */

export const WATCHLIST_MAX = 15
/** US ticker shape: 1–6 letters, optionally a class suffix (BRK.B, BF-B). */
export const WATCHLIST_TICKER_RE = /^[A-Z]{1,6}([.-][A-Z]{1,2})?$/

export const WATCHLIST_MIGRATION_WARNING =
  'The watchlist needs a database update — run supabase/apply_watchlist.sql in the Supabase SQL Editor.'

/** Upper-cases, trims and de-duplicates; returns the valid tickers (input order) and the rejected entries. Pure. */
export function normaliseWatchlist(input: readonly string[]): { tickers: string[]; invalid: string[] } {
  const tickers: string[] = []
  const invalid: string[] = []
  for (const raw of input) {
    const t = raw.trim().toUpperCase().replace(/^\$/, '')
    if (!t) continue
    if (!WATCHLIST_TICKER_RE.test(t)) { invalid.push(raw.trim()); continue }
    if (!tickers.includes(t)) tickers.push(t)
  }
  return { tickers, invalid }
}

/** The stored watchlist; migration_applied is false when the column does not exist yet. Pure. */
export function readWatchlist(row: Record<string, unknown> | null | undefined): { tickers: string[]; migration_applied: boolean } {
  if (!row) return { tickers: [], migration_applied: true } // no settings row yet — nothing saved
  if (!('watchlist' in row)) return { tickers: [], migration_applied: false }
  const raw = Array.isArray(row.watchlist) ? row.watchlist.filter((v): v is string => typeof v === 'string') : []
  return { tickers: normaliseWatchlist(raw).tickers.slice(0, WATCHLIST_MAX), migration_applied: true }
}

/** Watchlist stocks the run should add to its research list (those not already being researched). Pure. */
export function extraWatchlistTickers(watchlist: readonly string[], researched: readonly string[]): string[] {
  const seen = new Set(researched.map(t => t.toUpperCase()))
  return watchlist.filter(t => !seen.has(t.toUpperCase()))
}

/**
 * One line with the REAL screening verdict (checked in code with market data) of every watchlist stock, appended to the
 * run summary so it never relies on the AI's guesses. Empty when there is no watchlist or nothing was screened. Pure.
 */
export function watchlistScreeningNote(
  watchlist: readonly string[],
  screenings: ReadonlyArray<{ ticker: string; verdict: 'compliant' | 'non_compliant'; reasons: string[]; allowlisted?: boolean }>,
  islamic: boolean,
): string {
  const byTicker = new Map(screenings.map(s => [s.ticker, s]))
  const parts: string[] = []
  for (const t of watchlist) {
    const s = byTicker.get(t)
    if (!s) continue
    if (s.allowlisted) parts.push(`${t} always allowed`)
    else if (s.verdict === 'compliant') parts.push(`${t} passed`)
    else parts.push(`${t} failed (${s.reasons[0] ?? 'did not pass'})`)
  }
  if (parts.length === 0) return ''
  return `Watchlist ${islamic ? 'Shariah ' : ''}screening (checked in code with real data): ${parts.join('; ')}.`
}
