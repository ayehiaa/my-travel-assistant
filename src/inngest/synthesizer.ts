import { z } from 'zod'
import type { AgentOutput, PortfolioSnapshot, PortfolioSettings, TargetAllocationItem } from '@/types/database'
import { ANNUALISE_MIN_DAYS, MIN_HISTORY_DAYS, describeTarget, type HoldingMomentum, type RealReturnMetrics } from '@/lib/returnMetrics'
import { extractCashEntries, normaliseWithCash } from '@/lib/cashAllocation'
import { withIslamicMandate } from '@/lib/islamicMandate'
import { FULL_SCREENING_CONFIG, type EffectiveScreeningConfig } from '@/lib/screeningConfig'
import { MAX_FUND_WEIGHT_PCT, MAX_STOCK_WEIGHT_PCT, shariahFundList } from '@/lib/instruments'
import { callClaude } from '@/lib/aiCall'
import { assertCompleteResponse } from '@/lib/aiResponse'
import type { AiCallUsage } from '@/lib/aiCost'

export interface SynthesizerParams {
  agentOutputs:    Record<string, AgentOutput>
  snapshot:        PortfolioSnapshot
  settings:        PortfolioSettings
  recentSummaries: string[]
  /** Real account return vs target (Alpaca portfolio history) — the target verdict. */
  returnMetrics:   RealReturnMetrics
  /** Recent price change of each current holding — input only (which positions are weak / strong). */
  holdingMomentum?: { rows: HoldingMomentum[]; coverage_pct: number }
  /** True when the account holds only cash — build a portfolio instead of rebalancing one. */
  isNewPortfolio?:   boolean
  /** Starter candidates the agents researched (new portfolio only). */
  candidateTickers?: string[]
  /** Watchlist stocks (not held) the user asked to be assessed every run. */
  watchlistTickers?: string[]
  /** The run owner's Anthropic API key (resolved inside the Inngest step; never stored). */
  apiKey: string
  /** Effective screening config (specs/030); missing → full Islamic screening + stocks only. */
  screening?: EffectiveScreeningConfig
}

export interface SynthesizerOutput {
  /** Stocks only — reserved cash words have been converted into cash_target_pct. Σ target_pct + cash = 100. */
  target_allocation: TargetAllocationItem[]
  /** Share of the account to keep in cash (0–100). Absent on results memoised before specs/031 → 0. */
  cash_target_pct?: number
  /** Reserved-word entries the model put into target_allocation (converted into cash). */
  cash_converted?: string[]
  summary_text: string
  conflict_notes: string
  /** 'hold' = no rebalancing today (the current weights are kept). Absent on results memoised before this → 'rebalance'. */
  trade_decision?: TradeDecision
  /** One or two sentences: why trade today, or why holding is better. */
  decision_reason?: string
}

export type TradeDecision = 'rebalance' | 'hold'

export interface SynthesizerRunResult {
  result: SynthesizerOutput
  usage: AiCallUsage
}

export const SynthesisSchema = z.object({
  target_allocation: z.array(
    z.object({
      ticker:     z.string(),
      target_pct: z.number(),
      rationale:  z.string(),
    })
  ),
  cash_target_pct: z.number().min(0).max(100).optional().default(0),
  summary_text:   z.string(),
  conflict_notes: z.string(),
  trade_decision:  z.enum(['rebalance', 'hold']).optional().default('rebalance'),
  decision_reason: z.string().optional().default(''),
}).refine(
  o => {
    const sum = o.target_allocation.reduce((s, i) => s + i.target_pct, 0) + o.cash_target_pct
    // Rounding / small arithmetic slips are normalised below; only a clearly wrong total fails.
    return sum >= 90 && sum <= 110
  },
  { message: 'Allocation plus cash must sum to roughly 100% (90–110%)' }
)

/**
 * Turn the validated synthesizer JSON into the stored shape: reserved cash words → cash, zero weights dropped,
 * stocks + cash normalised to exactly 100. Pure; exported for tests.
 */
export function finaliseSynthesis(validated: z.infer<typeof SynthesisSchema>): SynthesizerOutput {
  const extracted = extractCashEntries(validated.target_allocation, validated.cash_target_pct)
  const converted = validated.target_allocation.filter(a => !extracted.stocks.includes(a)).map(a => a.ticker)
  const normalised = normaliseWithCash(extracted.stocks, extracted.cash_target_pct)
  return {
    target_allocation: normalised.stocks,
    cash_target_pct:   normalised.cash_target_pct,
    cash_converted:    converted,
    summary_text:      validated.summary_text,
    conflict_notes:    validated.conflict_notes,
    trade_decision:    validated.trade_decision,
    decision_reason:   validated.decision_reason,
  }
}

const OUTPUT_HEADER =
  'You are a senior portfolio strategist synthesizing analysis from multiple specialised agents ' +
  'into a unified investment recommendation. ' +
  'Return ONLY a raw JSON object (no markdown, no code fences) with exactly six fields: ' +
  '"trade_decision" ("rebalance" or "hold"), "decision_reason" (1–2 sentences), ' +
  '"target_allocation" (array of { ticker, target_pct, rationale }), ' +
  '"cash_target_pct" (number 0–100: share of the account to keep in cash), ' +
  '"summary_text" (100–200 word overall assessment string), ' +
  '"conflict_notes" (1–2 sentence summary of key agent disagreements, or empty string if none).\n\n'

/** How to use cash (specs/031). Exported for tests. */
export const CASH_RULES =
  'CASH — cash is held explicitly in "cash_target_pct", NEVER as a ticker:\n' +
  '  - Never put "CASH", "USD", "$", a money-market fund or a sweep fund in target_allocation (note: CASH is also a ' +
  'real bank stock — writing it as a ticker would be wrong either way).\n' +
  '  - Holding some cash makes sense when nothing compliant is attractive enough, when risk limits or concentration ' +
  'call for it, or when uncertainty is high. Otherwise keep cash_target_pct low (0 is fine) — idle cash earns nothing ' +
  'towards the target.\n' +
  '  - The stock target_pct values plus cash_target_pct must sum to 100.\n\n'

/** Daily runs: the model decides whether trading today is worth it (exported for tests). */
export const TRADE_DECISION_RULES =
  'TRADE DECISION — this analysis runs every trading day, so you must decide whether trading TODAY is worthwhile:\n' +
  '  - Choose "hold" (no trades) unless there is a material reason to change the portfolio: new information that changes ' +
  'the investment case for a position, a position well away from the weight you would choose, a concentration or risk ' +
  'problem, or a clearly better opportunity.\n' +
  '  - Ordinary daily or weekly price moves are NOT a reason to trade. Frequent trading costs money (spreads) and tends ' +
  'to buy high and sell low.\n' +
  '  - If you choose "hold", set target_allocation to the CURRENT weights of the holdings (and cash_target_pct to the ' +
  'current cash share); the app keeps the portfolio exactly as it is. Positions that fail screening are still sold.\n' +
  '  - If you choose "rebalance", change only what the reason calls for.\n' +
  '  - decision_reason: 1–2 sentences explaining the decision.\n\n'

const OUTPUT_FORMAT_DECISION =
  '  trade_decision: "rebalance" | "hold"\n' +
  '  decision_reason: string (1–2 sentences)\n'

const OUTPUT_FORMAT_ALLOCATION =
  '  target_allocation: array of { ticker: string, target_pct: number, rationale: string } ' +
  '(stocks and ETFs only — never cash; rationale max 20 words per ticker)\n' +
  '  cash_target_pct: number (0–100; stocks + cash_target_pct must sum to 100%)\n'

const TICKER_RULES =
  '  1. Use only real, valid US-traded ticker symbols of individual common stocks or ETFs (e.g. "MSFT", "AAPL", "SPUS"). ' +
  'Never use bonds, preferred shares, warrants, or leveraged / inverse ETFs.\n' +
  '  2. Never invent tickers or use sector labels as tickers (e.g. "Tech_Stocks" is invalid).\n'

const TICKER_RULES_ANY_SECURITY =
  '  1. Use only real, valid US-traded ticker symbols (e.g. "MSFT", "AAPL", or a listed ETF). Never use bonds or preferred shares.\n' +
  '  2. Never invent tickers or use sector labels as tickers (e.g. "Tech_Stocks" is invalid).\n'

/** Wording that depends on the screening config (specs/030). Full config = the spec-019 wording. Pure; exported for tests. */
export function synthesizerWording(cfg: EffectiveScreeningConfig): {
  tickerRules: string
  newPortfolioRules: string
  newHoldingsLine: string
} {
  const compliant = cfg.islamic ? 'Shariah-compliant ' : ''
  const etfs = cfg.islamic ? `Shariah-certified ETFs (${shariahFundList()})` : 'broad, low-cost ETFs'
  const caps = `no single company's stock may exceed ${MAX_STOCK_WEIGHT_PCT}% and no single ETF may exceed ${MAX_FUND_WEIGHT_PCT}%`
  const etfLine =
    `  - ETFs are treated like any other position. Use ${etfs} where they improve diversification — a broad one can be the ` +
    'core of the portfolio, with individual stocks around it. Only ETFs are allowed to go above the single-stock limit.\n'
  if (cfg.stocks_only) {
    return {
      tickerRules: TICKER_RULES,
      newPortfolioRules:
        `  - Allocate across 5–10 ${compliant}positions (individual common stocks and ETFs) sized for the risk profile; ${caps}.\n` +
        etfLine +
        '  - No bonds, preferred shares, warrants or leveraged / inverse ETFs.\n',
      newHoldingsLine:
        `You may recommend new ${compliant}stocks or ${etfs} not currently in the portfolio if they would improve it. ` +
        `Position limits: ${caps}. ` +
        `Holdings that are bonds, preferred shares or otherwise ${cfg.islamic ? 'non-compliant' : 'not stocks or ETFs'} should be given 0%.\n` +
        etfLine,
    }
  }
  return {
    tickerRules: TICKER_RULES_ANY_SECURITY,
    newPortfolioRules:
      `  - Allocate across 5–10 ${compliant}positions sized for the risk profile; ${caps}.\n` +
      etfLine +
      '  - No bonds or preferred shares.\n',
    newHoldingsLine:
      `You may recommend new ${compliant}stocks or ETFs not currently in the portfolio if they would improve it. ` +
      `Position limits: ${caps}.` +
      (cfg.islamic ? ' Holdings that are non-compliant should be given 0%.\n' : '\n') +
      etfLine,
  }
}

/** Prompt lines for the user's watchlist (empty when there is none). Pure; exported for tests. */
export function watchlistSection(watchlist: readonly string[]): string {
  if (watchlist.length === 0) return ''
  return (
    `--- WATCHLIST ---\nThe investor asked for these stocks to be considered on every run: ${watchlist.join(', ')}.\n` +
    'Weigh each one on the agent analysis like any candidate, on INVESTMENT MERIT ONLY. Include one only if it genuinely fits ' +
    'the risk profile and target; otherwise leave it out. Watchlist stocks do not count toward the limit on new instruments.\n' +
    'Do NOT guess whether a watchlist stock passes or fails Shariah / screening, and never exclude one because you suspect it ' +
    'might fail: every stock is screened in code with real data after you answer, and the real verdict is added to the summary.\n' +
    'In summary_text, say briefly for each watchlist stock whether it was included and the investment reason.\n\n'
  )
}

function buildNewPortfolioPrompt(
  settings:         PortfolioSettings,
  snapshot:         PortfolioSnapshot,
  candidateTickers: string[],
  cfg:              EffectiveScreeningConfig,
  watchlist:        readonly string[] = [],
): string {
  const wording = synthesizerWording(cfg)
  const horizonLabel = settings.target_horizon === 'annual' ? 'annually' : 'per month'
  return (
    OUTPUT_HEADER +
    `Risk profile: ${settings.risk_profile}\n` +
    `Target return: ${settings.target_return_pct}% ${horizonLabel}\n\n` +
    '--- NEW PORTFOLIO ---\n' +
    'The account holds no positions yet. You are BUILDING a first portfolio from cash, not rebalancing one.\n' +
    `Cash available to invest: $${snapshot.cash_usd.toFixed(2)}\n` +
    `Candidate stocks the agents researched: ${candidateTickers.join(', ')}\n\n` +
    watchlistSection(watchlist) +
    'Construction rules:\n' +
    wording.newPortfolioRules +
    `  - Prefer the researched candidates, but you may use other valid US-listed ${cfg.stocks_only ? 'stocks or ETFs' : 'securities'} if the agent analysis supports it.\n` +
    '  - Orders are whole shares, so very small positions may not be executable for small accounts.\n' +
    '  - There is no performance history yet: do not describe a performance gap; explain how the allocation is ' +
    'positioned to reach the target return.\n\n' +
    'IMPORTANT ticker rules — all tickers in target_allocation must follow these rules:\n' +
    wording.tickerRules +
    '  3. All recommended tickers will be validated against market data — invalid tickers will be stripped.\n\n' +
    CASH_RULES +
    'This is a new portfolio, so trade_decision must be "rebalance".\n\n' +
    'Output format — return a JSON object with exactly these six keys:\n' +
    OUTPUT_FORMAT_DECISION +
    OUTPUT_FORMAT_ALLOCATION +
    '  summary_text: string (100–200 word overall assessment of the new portfolio and why it fits the risk profile and target)\n' +
    '  conflict_notes: string (1–2 sentences on agent disagreements, or "" if none)'
  )
}

function signed(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
}

/**
 * The "PERFORMANCE VS TARGET" section from the REAL account return (time-weighted, deposits excluded), plus the
 * per-holding momentum clearly labelled as an input only. Pure; exported for tests.
 */
export function buildPerformanceSection(
  m: RealReturnMetrics,
  momentum?: { rows: HoldingMomentum[]; coverage_pct: number },
): string {
  let text = '--- PERFORMANCE VS TARGET (real account return from the broker; time-weighted, deposits/withdrawals excluded) ---\n'
  if (m.status !== 'ok' || m.period_return_pct === null || m.gap_pct === null) {
    text +=
      (m.status === 'unavailable'
        ? `  Account return history is unavailable right now (${m.reason ?? 'unknown reason'}).\n`
        : `  Insufficient history: ${m.reason ?? `fewer than ${MIN_HISTORY_DAYS} days.`} ` +
          `A reliable verdict needs at least ${MIN_HISTORY_DAYS} days since the programme started.\n`) +
      `  Target: ${m.target_annual_pct.toFixed(2)}% a year (compounded).\n\n` +
      'IMPORTANT — there is no reliable performance gap yet. Do NOT claim the portfolio is ahead of or behind its target. ' +
      'Focus on building / maintaining the target mix that fits the risk profile and is positioned to reach the target ' +
      'return over time; avoid chasing short-term moves.\n\n'
  } else {
    const period = `${m.start_date} to ${m.end_date} (${Math.round(m.days)} days, ` +
      `${m.window === 'programme_start' ? 'since the programme started' : 'last 3 months'})`
    const behind = m.gap_pct < 0
    text += `  Period:                  ${period}\n` +
      `  Period return:           ${signed(m.period_return_pct)}` +
      (m.method === 'equity' ? ' (equity change only — may include deposits/withdrawals; treat with caution)' : '') + '\n'
    if (m.basis === 'annualised' && m.annualised_return_pct !== null) {
      text +=
        `  Annualised (compounded): ${signed(m.annualised_return_pct)}\n` +
        `  Target (annual):         ${m.target_annual_pct.toFixed(2)}%\n` +
        `  Gap (annualised):        ${signed(m.gap_pct)} (${behind ? 'behind target' : 'ahead of target'})\n\n`
    } else {
      text +=
        `  Target for this period:  ${describeTarget(m)}\n` +
        `  Gap (period):            ${signed(m.gap_pct)} (${behind ? 'behind target' : 'ahead of target'}; ` +
        `window under ${ANNUALISE_MIN_DAYS} days, so it is compared unannualised)\n\n`
    }
    text += 'How to use this gap:\n' +
      (behind
        ? `  The portfolio is ${Math.abs(m.gap_pct).toFixed(2)} points behind its target. Consider whether the mix is ` +
          'positioned well for the target over the coming months, but do NOT chase short-term moves: a gap measured over ' +
          'weeks is mostly market noise, and selling recent losers to buy recent winners usually hurts. If the target is ' +
          'unrealistic for the risk profile, say so rather than taking excessive risk to close it.\n\n'
        : '  The portfolio is ahead of its target. Assess whether to maintain positioning or reduce risk ' +
          'to lock in gains while preserving the ability to stay on target.\n\n')
  }

  if (momentum && momentum.rows.length > 0) {
    text += '--- RECENT PER-HOLDING PRICE CHANGE (~30 days, current holdings only) ---\n' +
      'Input only, to see which positions are weak or strong — NOT the performance verdict (it ignores cash, sold ' +
      'positions and timing).' +
      (momentum.coverage_pct < 80 ? ` Covers only ${momentum.coverage_pct}% of holdings value.` : '') + '\n' +
      momentum.rows.map(r => `  ${r.ticker}: ${signed(r.return_pct)} (weight ${r.weight_pct.toFixed(1)}% of holdings)`).join('\n') +
      '\n\n'
  }
  return text
}

function buildSystemPrompt(
  settings:      PortfolioSettings,
  snapshot:      PortfolioSnapshot,
  returnMetrics: RealReturnMetrics,
  momentum:      { rows: HoldingMomentum[]; coverage_pct: number } | undefined,
  cfg:           EffectiveScreeningConfig,
  watchlist:     readonly string[] = [],
): string {
  const wording = synthesizerWording(cfg)
  const holdingsText   = snapshot.holdings
    .map(h => `  ${h.ticker} (${h.company_name}): $${h.total_value_usd.toFixed(2)}`)
    .join('\n')

  const horizonLabel   = settings.target_horizon === 'annual' ? 'annually' : 'per month'
  const hasGap = returnMetrics.status === 'ok' && returnMetrics.gap_pct !== null

  return (
    OUTPUT_HEADER +
    `Risk profile: ${settings.risk_profile}\n` +
    `Target return: ${settings.target_return_pct}% ${horizonLabel}\n\n` +
    'Current portfolio holdings:\n' +
    holdingsText + '\n' +
    `Cash: $${snapshot.cash_usd.toFixed(2)}\n` +
    `Total portfolio value: $${snapshot.total_value_usd.toFixed(2)}\n\n` +
    buildPerformanceSection(returnMetrics, momentum) +
    watchlistSection(watchlist) +
    wording.newHoldingsLine +
    'IMPORTANT ticker rules — all tickers in target_allocation must follow these rules:\n' +
    wording.tickerRules +
    '  3. Limit new additions to a maximum of 3 new instruments per recommendation (watchlist stocks excluded).\n' +
    '  4. All recommended tickers will be validated against market data — invalid tickers will be stripped.\n\n' +
    CASH_RULES +
    TRADE_DECISION_RULES +
    'Output format — return a JSON object with exactly these six keys:\n' +
    OUTPUT_FORMAT_DECISION +
    OUTPUT_FORMAT_ALLOCATION +
    (hasGap
      ? '  summary_text: string (100–200 word overall assessment; mention the performance gap and how the portfolio is positioned for the target)\n'
      : '  summary_text: string (100–200 word overall assessment; say there is not enough history for a performance verdict yet and how the mix is positioned for the target)\n') +
    '  conflict_notes: string (1–2 sentences on agent disagreements, or "" if none)'
  )
}

function buildUserPrompt(
  agentOutputs:    Record<string, AgentOutput>,
  recentSummaries: string[]
): string {
  const parts: string[] = []

  if (recentSummaries.length > 0) {
    for (const summary of recentSummaries) {
      parts.push(`[PAST CONTEXT]\n${summary}\n`)
    }
  }

  for (const [agentKey, output] of Object.entries(agentOutputs)) {
    parts.push(
      `[AGENT: ${agentKey}]\n` +
      `Stance: ${output.stance} | Confidence: ${output.confidence}\n` +
      `Analysis: ${output.analysis}`
    )
  }

  return parts.join('\n\n')
}

export async function runSynthesizer(params: SynthesizerParams): Promise<SynthesizerRunResult> {
  const { agentOutputs, snapshot, settings, recentSummaries, returnMetrics, holdingMomentum, isNewPortfolio, candidateTickers } = params
  const watchlist = params.watchlistTickers ?? []

  const cfg = params.screening ?? FULL_SCREENING_CONFIG
  const systemPrompt = withIslamicMandate(isNewPortfolio
    ? buildNewPortfolioPrompt(settings, snapshot, candidateTickers ?? [], cfg, watchlist)
    : buildSystemPrompt(settings, snapshot, returnMetrics, holdingMomentum, cfg, watchlist), cfg)

  const { text: raw, stopReason, usage } = await callClaude({
    role:   'synthesizer',
    name:   'synthesizer',
    system: systemPrompt,
    user:   buildUserPrompt(agentOutputs, recentSummaries),
    apiKey: params.apiKey,
  })

  // A refusal or a truncated answer must never become a recommendation — throw so the step retries / fails.
  assertCompleteResponse(stopReason, 'Synthesizer')

  // Extract the JSON object regardless of surrounding prose or code fences
  const jsonMatch = raw.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error('Synthesizer returned no JSON object')

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonMatch[0])
  } catch {
    throw new Error('Synthesizer returned malformed JSON')
  }

  const validationResult = SynthesisSchema.safeParse(parsed)
  if (!validationResult.success) {
    const messages = validationResult.error.issues.map(i => i.message).join('; ')
    throw new Error(`Synthesizer output failed schema validation: ${messages}`)
  }
  return { result: finaliseSynthesis(validationResult.data), usage }
}
