import { Suspense } from 'react'
import Link from 'next/link'
import HoldingsList, { type HoldingView } from './HoldingsList'
import PerformanceSection from './PerformanceSection'
import RefreshButton from './RefreshButton'
import { ChartSkeleton } from './HubSkeletons'
import { getLatestCompleteRecommendation, getLiveState, getRecentExecutions, getSettingsRow } from '@/lib/portfolioHubData'
import { readShariahScreening } from '@/lib/shariahRules'
import { effectiveScreeningConfig, readScreeningSettings, type EffectiveScreeningConfig } from '@/lib/screeningConfig'
import {
  computeDayChange,
  formatSignedPct,
  formatSignedUsd,
  hubHref,
  settingsHref,
  shariahBadgeFor,
  tradesForTicker,
  type ChartPeriod,
} from '@/lib/portfolioHub'
import { formatUsd } from '@/lib/portfolioCalculator'
import type { LiveHolding } from '@/types/database'
import type { RatioKey, ScreeningRatio, ShariahScreeningResult } from '@/types/shariah'

interface Props {
  userId: string
  period: ChartPeriod
}

const RATIO_KEYS: RatioKey[] = ['debt', 'cash_and_securities', 'receivables']
const RATIO_SHORT: Record<RatioKey, string> = { debt: 'Debt', cash_and_securities: 'Cash + securities', receivables: 'Receivables' }
const SOURCE_LABEL: Record<ScreeningRatio['source'], string> = { polygon: 'Polygon', ai_estimate: 'AI estimate', unavailable: 'unavailable' }

function ratioText(r: ScreeningRatio): string {
  if (r.value_pct === null) return '—'
  return `${r.basis === 'upper_bound' ? '≤ ' : ''}${r.value_pct.toFixed(1)}%`
}

// Fixed locale + time zone so server and client render the same string (no hydration mismatch)
function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
}

function toHoldingView(
  h: LiveHolding,
  total: number,
  screening: ShariahScreeningResult | null,
  recommendationId: string | null,
  executions: Awaited<ReturnType<typeof getRecentExecutions>>,
  current: EffectiveScreeningConfig,
): HoldingView {
  const badge = shariahBadgeFor(h.ticker, screening, current)
  return {
    ticker:           h.ticker,
    company_name:     h.company_name,
    qty:              h.qty,
    value_usd:        h.total_value_usd,
    pct_of_portfolio: total > 0 ? (h.total_value_usd / total) * 100 : 0,
    avg_entry_price:  h.avg_entry_price ?? null,
    current_price:    h.current_price ?? null,
    cost_basis:       h.cost_basis ?? null,
    unrealized_pl:    h.unrealized_pl ?? null,
    unrealized_plpc:  h.unrealized_plpc ?? null,
    shariah: badge.kind === 'unscreened' || badge.kind === 'off' || badge.kind === 'allowed'
      ? { kind: badge.kind, reason: null, ratios: [], ratioSource: null, nonPermissibleIncomePct: null, screenedAt: null, recommendationId }
      : {
          kind:   badge.kind,
          reason: badge.reason,
          ratios: RATIO_KEYS.map(k => ({
            label:  RATIO_SHORT[k],
            value:  ratioText(badge.screening.ratios[k]),
            status: badge.screening.ratios[k].status,
            source: SOURCE_LABEL[badge.screening.ratios[k].source],
          })),
          ratioSource:             badge.screening.ratio_source,
          nonPermissibleIncomePct: badge.screening.non_permissible_income_pct,
          screenedAt:              badge.screening.screened_at,
          recommendationId,
        },
    trades: tradesForTicker(executions, h.ticker),
  }
}

const CARD = 'rounded-xl border border-[var(--rule)] bg-white p-4 md:p-5'

/**
 * Overview tab (specs/028): account value, performance and holdings only. Status (paper/live, dry run, pause,
 * autopilot, approvals, setup) is in the hub's status strip; allocation vs target lives in Rebalance.
 */
export default async function OverviewTab({ userId, period }: Props) {
  const [live, latestRec, executions, settingsRow] = await Promise.all([
    getLiveState(userId),
    getLatestCompleteRecommendation(userId),
    getRecentExecutions(userId, 50),
    getSettingsRow(userId).catch(() => null),
  ])

  if (!live.connected) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-[var(--rule)] px-6 py-12 text-center">
        <p className="font-semibold text-[var(--ink-2)]">Connect your Alpaca account</p>
        <p className="max-w-md text-sm text-[var(--ink-3)]">
          Your holdings and cash are read live from Alpaca. Connect an account to see your portfolio.
        </p>
        <Link
          href={settingsHref('setup', 'alpaca')}
          className="rounded-lg bg-[var(--blue-700)] px-4 py-2 text-sm font-semibold text-white"
        >
          Go to Settings → Setup
        </Link>
      </div>
    )
  }

  if (live.liveError || !live.portfolio) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        <span className="min-w-0">
          Could not reach Alpaca to load your portfolio. If this keeps happening, check your connection in{' '}
          <Link href={settingsHref('setup', 'alpaca')} className="font-semibold underline">Settings → Setup</Link>.
        </span>
        <RefreshButton label="Retry" busyLabel="Retrying…" className="text-amber-800" />
      </div>
    )
  }

  const p = live.portfolio
  const accountValue = p.equity_usd ?? p.total_value_usd
  const dayChange = computeDayChange(p.equity_usd, p.last_equity_usd)
  const screening = latestRec ? readShariahScreening(latestRec as Parameters<typeof readShariahScreening>[0]) : null
  const currentScreening = effectiveScreeningConfig(readScreeningSettings(settingsRow))
  const holdings = p.holdings.map(h => toHoldingView(h, p.total_value_usd, screening, (latestRec?.id as string) ?? null, executions, currentScreening))
  const flagged = holdings.filter(h => h.shariah.kind === 'flagged')
  const totalPl = p.holdings.reduce((s, h) => s + (h.unrealized_pl ?? 0), 0)
  const hasPl = p.holdings.some(h => h.unrealized_pl !== undefined)

  return (
    <div className="space-y-4">
      {/* Account value */}
      <section className={CARD} aria-labelledby="account-value-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 id="account-value-heading" className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-3)]">Account value</h3>
          <span className="flex items-center gap-2 text-xs text-[var(--ink-3)]">
            <span suppressHydrationWarning>as of {formatTime(p.fetched_at)}</span>
            <span className="text-[var(--rule)]" aria-hidden="true">·</span>
            <RefreshButton className="text-[var(--ink-3)]" />
          </span>
        </div>
        <p className="mt-1 break-words font-mono text-3xl font-bold text-[var(--ink)] md:text-4xl">{formatUsd(accountValue)}</p>
        {dayChange ? (
          <p className={`mt-1 font-mono text-sm font-semibold ${dayChange.change_usd >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatSignedUsd(dayChange.change_usd)}
            {dayChange.change_pct !== null && ` (${formatSignedPct(dayChange.change_pct)})`}
            <span className="ml-1 font-sans font-normal text-[var(--ink-3)]">today</span>
          </p>
        ) : (
          <p className="mt-1 text-sm text-[var(--ink-3)]">Today’s change unavailable</p>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--rule-soft)] pt-3 text-sm md:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs text-[var(--ink-3)]">Cash</dt>
            <dd className="truncate font-mono font-semibold text-[var(--ink)]">{formatUsd(p.cash_usd)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-[var(--ink-3)]">Invested</dt>
            <dd className="truncate font-mono font-semibold text-[var(--ink)]">{formatUsd(p.total_value_usd - p.cash_usd)}</dd>
          </div>
          {hasPl && (
            <div className="min-w-0">
              <dt className="text-xs text-[var(--ink-3)]">Unrealised P&amp;L</dt>
              <dd className={`truncate font-mono font-semibold ${totalPl >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatSignedUsd(totalPl)}</dd>
            </div>
          )}
        </dl>
      </section>

      <Suspense key={period} fallback={<ChartSkeleton />}>
        <PerformanceSection userId={userId} period={period} />
      </Suspense>

      <section className={CARD} aria-labelledby="holdings-heading">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="holdings-heading" className="text-sm font-semibold text-[var(--ink)]">Holdings</h3>
          <span className="text-xs text-[var(--ink-3)]">{p.holdings.length} stock{p.holdings.length === 1 ? '' : 's'} · tap for details</span>
        </div>
        {flagged.length > 0 && (
          <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            ⚠ {flagged.map(h => h.ticker).join(', ')} failed the latest Shariah screening — the recommendation sells{' '}
            {flagged.length === 1 ? 'it' : 'them'}. <Link href={hubHref({ tab: 'rebalance' })} className="font-semibold underline">Review</Link>
          </p>
        )}
        {holdings.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--ink-3)]">
            {p.cash_usd > 0
              ? 'No positions yet. Run an analysis in Rebalance to get a starting portfolio built from your cash.'
              : 'No positions or cash in this Alpaca account yet. Fund the account to get started.'}
          </p>
        ) : (
          <HoldingsList holdings={holdings} />
        )}
      </section>
    </div>
  )
}
