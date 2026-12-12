'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/context/ToastContext'
import { WATCHLIST_MAX, WATCHLIST_MIGRATION_WARNING, normaliseWatchlist } from '@/lib/watchlist'
import { ALLOWLIST_MIGRATION_WARNING, SCREENING_ALLOWLIST_MAX } from '@/lib/screeningConfig'
import { SETTINGS_CARD, SETTINGS_CARD_TITLE } from './settingsCard'

type ListKind = 'watchlist' | 'allowlist'

const LISTS: Record<ListKind, {
  endpoint: string
  responseKey: 'watchlist' | 'allowlist'
  title: string
  description: string
  max: number
  migrationWarning: string
  placeholder: string
  footer: string
  /** Asked before ADDING tickers; the server requires the confirmation too. */
  confirm: ((tickers: string[]) => string) | null
  addedToast: (tickers: string[]) => string
}> = {
  watchlist: {
    endpoint:         '/api/portfolio/watchlist',
    responseKey:      'watchlist',
    title:            'Watchlist',
    description:      'Stocks the agents assess on every run, even if you don’t own them. Each one is screened and either picked or left out with a reason.',
    max:              WATCHLIST_MAX,
    migrationWarning: WATCHLIST_MIGRATION_WARNING,
    placeholder:      'e.g. NVDA, AMD',
    footer:           'US stocks tradeable on Alpaca · each extra stock adds a little to the run’s AI cost',
    confirm:          null,
    addedToast:       t => `Added ${t.join(', ')} — included from the next analysis`,
  },
  allowlist: {
    endpoint:         '/api/portfolio/screening-allowlist',
    responseKey:      'allowlist',
    title:            'Always allow',
    description:      'Stocks you accept in every case. They skip all screening checks (Shariah and the stocks-and-ETFs rule), are never removed or sold for screening reasons, and can always be bought. Position caps and risk limits still apply. This list does not add stocks to the analysis — use the watchlist for that.',
    max:              SCREENING_ALLOWLIST_MAX,
    migrationWarning: ALLOWLIST_MIGRATION_WARNING,
    placeholder:      'e.g. AAPL',
    footer:           'Takes effect for the next analysis and for any buy you execute from now on',
    confirm:          t => `${t.join(', ')} will skip every screening check (including Shariah) and can be bought in all cases. Continue?`,
    addedToast:       t => `${t.join(', ')} will always be allowed`,
  },
}

interface Props {
  kind: ListKind
  initial: string[]
  /** False when the database column for this list does not exist yet. */
  migrationApplied: boolean
}

/** Editable list of tickers (watchlist or always-allow list) on Portfolio → Settings. */
export default function TickerListCard({ kind, initial, migrationApplied }: Props) {
  const cfg = LISTS[kind]
  const router = useRouter()
  const toast = useToast()
  const [tickers, setTickers] = useState<string[]>(initial)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const headingId = `${kind}-heading`
  const inputId = `${kind}-add`

  async function save(next: string[], success: string, confirmed = false): Promise<boolean> {
    setSaving(true)
    try {
      const res = await fetch(cfg.endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tickers: next, ...(confirmed ? { confirm: true } : {}) }),
      })
      const data = await res.json().catch(() => ({})) as Record<string, unknown>
      const saved = data[cfg.responseKey]
      if (!res.ok || !Array.isArray(saved)) {
        toast(typeof data.error === 'string' ? data.error : `The ${cfg.title.toLowerCase()} list could not be saved`, 'error')
        return false
      }
      setTickers(saved as string[])
      toast(success, 'success')
      router.refresh()
      return true
    } catch {
      toast(`The ${cfg.title.toLowerCase()} list could not be saved`, 'error')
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
    if (tickers.length + fresh.length > cfg.max) {
      toast(`This list holds up to ${cfg.max} stocks`, 'error')
      return
    }
    if (cfg.confirm && !window.confirm(cfg.confirm(fresh))) return
    if (await save([...tickers, ...fresh], cfg.addedToast(fresh), cfg.confirm !== null)) setDraft('')
  }

  return (
    <section className={SETTINGS_CARD} aria-labelledby={headingId}>
      <h2 id={headingId} className={SETTINGS_CARD_TITLE}>{cfg.title}</h2>
      <p className="mt-1 text-sm text-[var(--ink-3)]">{cfg.description}</p>

      {!migrationApplied ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{cfg.migrationWarning}</p>
      ) : (
        <>
          {tickers.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={`${cfg.title} stocks`}>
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
            <label htmlFor={inputId} className="sr-only">Add tickers</label>
            <input
              id={inputId}
              value={draft}
              onChange={e => setDraft(e.target.value.toUpperCase())}
              placeholder={cfg.placeholder}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              disabled={saving || tickers.length >= cfg.max}
              className="min-w-0 flex-1 rounded-lg border border-[var(--rule)] px-3 py-2 font-mono text-sm uppercase text-[var(--ink)] placeholder:normal-case placeholder:text-[var(--ink-4)]"
            />
            <button
              type="submit"
              disabled={saving || !draft.trim() || tickers.length >= cfg.max}
              className="rounded-lg bg-[var(--blue-700)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Add'}
            </button>
          </form>
          <p className="mt-2 text-xs text-[var(--ink-4)]">{tickers.length}/{cfg.max} · {cfg.footer}</p>
        </>
      )}
    </section>
  )
}
