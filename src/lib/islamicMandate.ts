import { MAX_FUND_WEIGHT_PCT, MAX_STOCK_WEIGHT_PCT, shariahFundList } from '@/lib/instruments'
import { FULL_SCREENING_CONFIG, isFullScreening, type EffectiveScreeningConfig } from '@/lib/screeningConfig'

/**
 * Shared ISLAMIC MANDATE block appended to every agent and synthesizer system prompt (full screening = spec 019).
 * Prompts guide the models; the binding enforcement is in code (src/lib/shariahRules.ts,
 * the Shariah reviewer step and the execution guards).
 */
const POSITION_LIMIT_LINE =
  `  - Position limits: no single company's stock may exceed ${MAX_STOCK_WEIGHT_PCT}% of the portfolio; ` +
  `one ETF / fund may be up to ${MAX_FUND_WEIGHT_PCT}%.`

export const ISLAMIC_MANDATE =
  '\n\n--- ISLAMIC MANDATE (binding for this investor) ---\n' +
  'This investor holds Shariah-compliant INDIVIDUAL COMMON STOCKS and Shariah-certified ETFs. Every idea you discuss or recommend must respect this:\n' +
  '  - Allowed: individual common stocks of companies whose main business is permissible and which pass Shariah (AAOIFI) screening, ' +
  `and Shariah-certified ETFs (${shariahFundList()}) — treat these like any other position; a broad one can be the portfolio's core.\n` +
  '  - Forbidden instruments: conventional bonds and other interest-bearing fixed income, ETFs and funds that are not Shariah-certified, ' +
  'preferred shares, options, futures and other derivatives, short selling, margin / leverage, interest-bearing deposits.\n' +
  '  - Forbidden business activities: conventional banking, insurance and other interest-based finance, alcohol, pork, ' +
  'tobacco, gambling, adult entertainment, weapons / defence.\n' +
  '  - Financial screens: interest-bearing debt, cash + interest-bearing securities, and receivables must each be under 30% of ' +
  'market capitalisation; non-permissible income must be under 5% of revenue.\n' +
  POSITION_LIMIT_LINE + '\n' +
  '  - Do not suggest a ticker because it is popular; if you are unsure whether a company is compliant, do not recommend it.\n' +
  '  - Every ticker is independently screened in code afterwards; non-compliant tickers will be removed and sold.\n'

/**
 * The mandate for the effective screening config (specs/030):
 * - full config → exactly ISLAMIC_MANDATE;
 * - Islamic on with some parts → an Islamic mandate naming only the enabled parts (+ stocks-only wording when on);
 * - Islamic off + stocks-only → a short investment mandate (individual common stocks only);
 * - everything off → '' (no mandate).
 */
export function buildScreeningMandate(cfg: EffectiveScreeningConfig): string {
  const base = baseMandate(cfg)
  if (!base || !cfg.allowlist || cfg.allowlist.length === 0) return base
  return base +
    `  - Investor-approved exceptions: ${cfg.allowlist.join(', ')}. The investor accepts these in every case — they are exempt ` +
    'from the screens above, will not be removed or sold for screening reasons, and may be recommended on their merits.\n'
}

function baseMandate(cfg: EffectiveScreeningConfig): string {
  if (isFullScreening(cfg)) return ISLAMIC_MANDATE
  if (!cfg.islamic && !cfg.stocks_only) return ''

  if (!cfg.islamic) {
    return (
      '\n\n--- INVESTMENT MANDATE (binding for this investor) ---\n' +
      'This investor holds INDIVIDUAL COMMON STOCKS and ETFs — treat ETFs like any other position:\n' +
      '  - Forbidden instruments: bonds and other fixed income, preferred shares, warrants, notes, leveraged or inverse ETFs.\n' +
      POSITION_LIMIT_LINE + '\n' +
      '  - Every ticker is checked in code afterwards; anything that is not a stock or ETF will be removed and sold.\n'
    )
  }

  const lines: string[] = []
  lines.push('This investor holds Shariah-compliant INDIVIDUAL COMMON STOCKS and Shariah-certified ETFs. Every idea you discuss or recommend must respect this:')
  lines.push(`  - Shariah-certified ETFs (${shariahFundList()}) are treated like any other position; other funds are not acceptable.`)
  lines.push(cfg.stocks_only
    ? '  - Forbidden instruments: conventional bonds and other interest-bearing fixed income, preferred shares, warrants, ' +
      'options, futures and other derivatives, short selling, margin / leverage, interest-bearing deposits.'
    : '  - Forbidden instruments: conventional bonds and other interest-bearing fixed income, options, futures and other derivatives, ' +
      'short selling, margin / leverage, interest-bearing deposits.')
  if (cfg.business) {
    lines.push('  - Forbidden business activities: conventional banking, insurance and other interest-based finance, alcohol, pork, ' +
      'tobacco, gambling, adult entertainment, weapons / defence.')
  }
  if (cfg.financial) {
    lines.push('  - Financial screens: interest-bearing debt, cash + interest-bearing securities, and receivables must each be under 30% of ' +
      'market capitalisation; non-permissible income must be under 5% of revenue.')
  }
  lines.push(POSITION_LIMIT_LINE)
  lines.push('  - Do not suggest a ticker because it is popular; if you are unsure whether it passes these screens, do not recommend it.')
  lines.push('  - Every ticker is independently screened in code afterwards; tickers that fail will be removed and sold.')
  return '\n\n--- ISLAMIC MANDATE (binding for this investor) ---\n' + lines.join('\n') + '\n'
}

/** Append the mandate for `cfg` (default: full screening) to a system prompt. */
export function withIslamicMandate(systemPrompt: string, cfg: EffectiveScreeningConfig = FULL_SCREENING_CONFIG): string {
  return systemPrompt + buildScreeningMandate(cfg)
}
