import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAuthUser } from '@/lib/auth'
import { hasFeature } from '@/lib/access'
import { createClient } from '@/lib/supabase/server'
import { logAudit } from '@/lib/auditLogger'
import { isTradeableAsset } from '@/lib/alpacaClient'
import { loadAlpacaCredentials } from '@/lib/alpacaLivePortfolio'
import { WATCHLIST_MAX, WATCHLIST_MIGRATION_WARNING, normaliseWatchlist, readWatchlist } from '@/lib/watchlist'

const BodySchema = z.object({
  tickers: z.array(z.string().max(12)).max(WATCHLIST_MAX * 2),
})

/**
 * PUT /api/portfolio/watchlist — replace the watchlist (stocks the analysis assesses on every run).
 * Newly added tickers must be active, tradeable assets on the user's Alpaca account (when one is connected).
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
  if (tickers.length > WATCHLIST_MAX) {
    return NextResponse.json({ error: `The watchlist holds up to ${WATCHLIST_MAX} stocks` }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: row, error: readError } = await supabase.from('portfolio_settings').select('*').eq('user_id', user.id).maybeSingle()
  if (readError) return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  const before = readWatchlist(row as Record<string, unknown> | null)
  if (row && !before.migration_applied) return NextResponse.json({ error: WATCHLIST_MIGRATION_WARNING }, { status: 409 })

  // Only check symbols that are new to the list (keeps removals and re-saves fast)
  const added = tickers.filter(t => !before.tickers.includes(t))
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
          return { t, ok: true } // Alpaca unavailable — the analysis validates the symbol again on each run
        }
      }))
      const bad = checks.filter(c => !c.ok).map(c => c.t)
      if (bad.length > 0) {
        return NextResponse.json({ error: `Alpaca does not list ${bad.join(', ')} as a tradeable stock` }, { status: 400 })
      }
    }
  }

  const { data: written, error } = await supabase
    .from('portfolio_settings')
    .upsert({ user_id: user.id, watchlist: tickers, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    .select('user_id')
  if (error || !written || written.length === 0) {
    // Most likely the column does not exist yet
    return NextResponse.json({ error: WATCHLIST_MIGRATION_WARNING }, { status: 409 })
  }

  await logAudit({
    performedBy:   user.id,
    action:        'portfolio_settings_updated',
    tripId:        null,
    changedFields: { watchlist: { before: before.tickers, after: tickers } },
  })
  return NextResponse.json({ watchlist: tickers })
}
