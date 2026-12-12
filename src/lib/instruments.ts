/**
 * Which kinds of security the portfolio may hold, and how large a position may be. Pure — no I/O.
 *
 * Individual common stocks and ETFs / funds are treated alike: both can be bought, held and rebalanced. Preferred
 * shares, warrants, rights, notes and bonds are never bought. Under Islamic screening a fund passes only when it is a
 * recognised Shariah-certified fund (its own Shariah board screens the holdings) — see SHARIAH_CERTIFIED_FUNDS.
 */

/** Largest weight for a single company's stock. */
export const MAX_STOCK_WEIGHT_PCT = 20

/** Largest weight for one ETF / fund (a diversified fund can be the portfolio's core). */
export const MAX_FUND_WEIGHT_PCT = 50

/** Polygon security types that are exchange-traded funds or other pooled funds. */
const FUND_TYPES = new Set(['ETF', 'ETV', 'FUND'])

/** True for an ETF / fund security type. */
export function isFundType(type: string | null | undefined): boolean {
  return typeof type === 'string' && FUND_TYPES.has(type.trim().toUpperCase())
}

/** True for a security type the portfolio may hold: a common stock ("CS") or an ETF / fund. Unknown → false. */
export function isAllowedInstrument(type: string | null | undefined): boolean {
  return typeof type === 'string' && (type.trim().toUpperCase() === 'CS' || isFundType(type))
}

/**
 * US-listed ETFs with a Shariah supervisory board (their holdings are screened by the fund itself). Under Islamic
 * screening these are the only funds that pass. Kept deliberately short and conservative; a user can accept any other
 * ticker with the always-allow list.
 */
export const SHARIAH_CERTIFIED_FUNDS: Readonly<Record<string, string>> = {
  SPUS: 'SP Funds S&P 500 Sharia Industry Exclusions ETF',
  HLAL: 'Wahed FTSE USA Shariah ETF',
  UMMA: 'Wahed Dow Jones Islamic World ETF',
  SPWO: 'SP Funds S&P World (ex-US) ETF',
  SPTE: 'SP Funds S&P Global Technology ETF',
  SPRE: 'SP Funds S&P Global REIT Sharia ETF',
  SPSK: 'SP Funds Dow Jones Global Sukuk ETF',
}

export function isShariahCertifiedFund(ticker: string): boolean {
  return Object.prototype.hasOwnProperty.call(SHARIAH_CERTIFIED_FUNDS, ticker.trim().toUpperCase())
}

/** "SPUS, HLAL, …" for prompts. */
export function shariahFundList(): string {
  return Object.keys(SHARIAH_CERTIFIED_FUNDS).join(', ')
}

/**
 * Position cap for one holding. A fund gets MAX_FUND_WEIGHT_PCT, never less than the stock cap in force
 * (so a user limit above 50% still applies to funds too).
 */
export function positionCapPct(isFund: boolean, stockCapPct: number = MAX_STOCK_WEIGHT_PCT): number {
  return isFund ? Math.max(stockCapPct, MAX_FUND_WEIGHT_PCT) : stockCapPct
}
