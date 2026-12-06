'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/context/ToastContext'
import { WATCHLIST_MAX, WATCHLIST_MIGRATION_WARNING, normaliseWatchlist } from '@/lib/watchlist'
import { SETTINGS_CARD, SETTINGS_CARD_TITLE } from './settingsCard'

interface Props {
  initial: string[]
  /** False when the watchlist column does not exist yet (supabase/apply_watchlist.sql not run). */
  migrationApplied: boolean
}

/** Watchlist: stocks the analysis agents assess on every run, even when not held. */
export default function WatchlistCard({ initial, migrationApplied }: Props) {
  const router = useRouter()
  const toast = useToast()
  const [tickers, setTickers] = useState<string[]>(initial)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(next: string[], success: string): Promise<boolean> {
    setSaving(true)
    try {
      const res = await fetch('/api/portfolio/watchlist', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tickers: next }),
      })
      const data = await res.json().catch(() => ({})) as { watchlist?: string[]; error?: string }
      if (!res.ok || !data.watchlist) {
        toast(data.error ?? 'The watchlist could not be saved', 'error')
        return false
      }
      setTickers(data.watchlist)
      toast(success, 'success')
      router.refresh()
      return true
    } catch {
      toast('The watchlist could not be saved', 'error')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    const { tickers: entered, invalid } = normaliseWatchlist(draft.split(/[\s,]+/))
    if (invalid.length > 0) {
      toast(`Not a valid ticker: ${invalid.join(', ')}`, 'error')
      return
    }
    const fresh = entered.filter(t => !tickers.includes(t))
    if (fresh.length === 0) {
      setDraft('')
      return
    }
    if (tickers.length + fresh.length > WATCHLIST_MAX) {
      toast(`The watchlist holds up to ${WATCHLIST_MAX} stocks`, 'error')
      return
    }
    if (await save([...tickers, ...fresh], `Added ${fresh.join(', ')} — included from the next analysis`)) setDraft('')
  }

  return (
    <section className={SETTINGS_CARD} aria-labelledby="watchlist-heading">
      <h2 id="watchlist-heading" className={SETTINGS_CARD_TITLE}>Watchlist</h2>
      <p className="mt-1 text-sm text-[var(--ink-3)]">
        Stocks the agents assess on every run, even if you don’t own them. Each one is screened and either picked or
        left out with a reason.
      </p>

      {!migrationApplied ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{WATCHLIST_MIGRATION_WARNING}</p>
      ) : (
        <>
          {tickers.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Watchlist stocks">
              {tickers.map(t => (
                <li key={t} className="flex items-center gap-1 rounded-full bg-[var(--paper-2)] py-1 pl-3 pr-1 font-mono text-sm font-semibold text-[var(--ink)]">
                  {t}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => save(tickers.filter(x => x !== t), `Removed ${t}`)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-white hover:text-[var(--ink)] disabled:opacity-50"
                    aria-label={`Remove ${t}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-[var(--ink-3)]">No stocks yet.</p>
          )}

          <form onSubmit={add} className="mt-3 flex gap-2">
            <label htmlFor="watchlist-add" className="sr-only">Add tickers</label>
            <input
              id="watchlist-add"
              value={draft}
              onChange={e => setDraft(e.target.value.toUpperCase())}
              placeholder="e.g. NVDA, AMD"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              disabled={saving || tickers.length >= WATCHLIST_MAX}
              className="min-w-0 flex-1 rounded-lg border border-[var(--rule)] px-3 py-2 font-mono text-sm uppercase text-[var(--ink)] placeholder:normal-case placeholder:text-[var(--ink-4)]"
            />
            <button
              type="submit"
              disabled={saving || !draft.trim() || tickers.length >= WATCHLIST_MAX}
              className="rounded-lg bg-[var(--blue-700)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Add'}
            </button>
          </form>
          <p className="mt-2 text-xs text-[var(--ink-4)]">
            {tickers.length}/{WATCHLIST_MAX} · US stocks tradeable on Alpaca · each extra stock adds a little to the run’s AI cost
          </p>
        </>
      )}
    </section>
  )
}
