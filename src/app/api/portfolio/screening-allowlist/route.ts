import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAuthUser } from '@/lib/auth'
import { hasFeature } from '@/lib/access'
import { createClient } from '@/lib/supabase/server'
import { logAudit } from '@/lib/auditLogger'
import { isTradeableAsset } from '@/lib/alpacaClient'
import { loadAlpacaCredentials } from '@/lib/alpacaLivePortfolio'
import { normaliseWatchlist } from '@/lib/watchlist'
import { ALLOWLIST_MIGRATION_WARNING, SCREENING_ALLOWLIST_MAX, readScreeningSettings } from '@/lib/screeningConfig'

const BodySchema = z.object({
  tickers: z.array(z.string().max(12)).max(SCREENING_ALLOWLIST_MAX * 2),
  /** Required when the change ADDS tickers: they will skip every screening check. */
  confirm: z.boolean().optional(),
})

/**
 * PUT /api/portfolio/screening-allowlist — replace the always-allow list (screening_settings.allowlist).
 * Listed tickers skip every screening check (Islamic and stocks-only) at analysis and execution; risk limits still apply.
 * Adding tickers weakens screening, so it needs `confirm: true`. New tickers must be tradeable on Alpaca when connected.
 */
export async function PUT(request: NextRequest) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasFeature(user.access, 'portfolio')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }
  const parsed = BodySchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })

  const { tickers, invalid } = normaliseWatchlist(parsed.data.tickers)
  if (invalid.length > 0) {
    return NextResponse.json({ error: `Not a valid ticker: ${invalid.join(', ')} — use symbols such as NVDA or BRK.B` }, { status: 400 })
  }
  if (tickers.length > SCREENING_ALLOWLIST_MAX) {
    return NextResponse.json({ error: `The always-allow list holds up to ${SCREENING_ALLOWLIST_MAX} stocks` }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: row, error: readError } = await supabase.from('portfolio_settings').select('*').eq('user_id', user.id).maybeSingle()
  if (readError) return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  const settingsRow = row as Record<string, unknown> | null
  const state = readScreeningSettings(settingsRow)
  if (settingsRow && !state.migration_applied) return NextResponse.json({ error: ALLOWLIST_MIGRATION_WARNING }, { status: 409 })

  const added = tickers.filter(t => !state.allowlist.includes(t))
  if (added.length > 0 && parsed.data.confirm !== true) {
    return NextResponse.json(
      { error: `Confirm: ${added.join(', ')} will skip every screening check and can be bought in all cases` },
      { status: 400 },
    )
  }

  if (added.length > 0) {
    let creds = null
    try {
      creds = await loadAlpacaCredentials(user.id)
    } catch {
      creds = null
    }
    if (creds) {
      const checks = await Promise.all(added.map(async t => {
        try {
          return { t, ok: await isTradeableAsset(t, creds.keyId, creds.secret, creds.isPaper) }
        } catch {
          return { t, ok: true } // Alpaca unavailable — orders are validated again at execution
        }
      }))
      const bad = checks.filter(c => !c.ok).map(c => c.t)
      if (bad.length > 0) {
        return NextResponse.json({ error: `Alpaca does not list ${bad.join(', ')} as tradeable` }, { status: 400 })
      }
    }
  }

  // Merge into the existing jsonb so the screening toggles are kept as they are
  const existing = settingsRow?.screening_settings
  const base = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing as Record<string, unknown> : {}
  const rest: Record<string, unknown> = { ...base }
  delete rest.allowlist
  const next = tickers.length > 0 ? { ...rest, allowlist: tickers } : rest
  const { data: written, error } = await supabase
    .from('portfolio_settings')
    .upsert({ user_id: user.id, screening_settings: next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    .select('user_id')
  if (error || !written || written.length === 0) {
    return NextResponse.json({ error: ALLOWLIST_MIGRATION_WARNING }, { status: 409 })
  }

  await logAudit({
    performedBy:   user.id,
    action:        'screening_settings_updated',
    tripId:        null,
    changedFields: { allowlist: { before: state.allowlist, after: tickers } },
  })
  return NextResponse.json({ allowlist: tickers })
}
