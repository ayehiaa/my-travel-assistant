import { OUTCOME_LABELS, SOURCE_LABELS, type StockCheckRow, type StockOutcome } from '@/lib/stocksChecked'

const OUTCOME_STYLE: Record<StockOutcome, string> = {
  picked: 'bg-emerald-100 text-emerald-800',
  sold: 'bg-amber-100 text-amber-800',
  not_picked: 'bg-[var(--paper-3)] text-[var(--ink-3)]',
  failed_screening: 'bg-red-100 text-red-800',
  not_tradeable: 'bg-red-100 text-red-800',
}

/** Every stock one run looked at: where it came from (held, starter list, watchlist, AI idea) and what happened to it. */
export default function StocksChecked({ rows, traced }: { rows: StockCheckRow[]; traced: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-[var(--ink-3)]">No stocks were recorded for this run.</p>
  const picked = rows.filter(r => r.outcome === 'picked').length
  return (
    <div>
      <p className="mb-3 text-xs text-[var(--ink-3)]">
        {rows.length} stock{rows.length === 1 ? '' : 's'} checked · {picked} picked. The app only looks at your holdings
        (or a starter list), your watchlist and up to 3 new AI ideas per run — not the whole market.
      </p>
      <ul className="divide-y divide-[var(--rule-soft)]">
        {rows.map(r => (
          <li key={r.ticker} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--ink)]">
                {r.ticker}
                {r.name && <span className="ml-2 font-normal text-[var(--ink-3)]">{r.name}</span>}
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-3)]">{r.sources.map(s => SOURCE_LABELS[s]).join(' · ')}</p>
              {r.detail && <p className="mt-1 line-clamp-2 break-words text-xs text-[var(--ink-2)]">{r.detail}</p>}
            </div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${OUTCOME_STYLE[r.outcome]}`}>
              {OUTCOME_LABELS[r.outcome]}{r.target_pct !== null ? ` · ${r.target_pct.toFixed(1)}%` : ''}
            </span>
          </li>
        ))}
      </ul>
      {!traced && (
        <p className="mt-2 text-xs text-[var(--ink-3)]">
          This run was saved before sources were recorded, so watchlist and starter-list stocks it did not pick are not shown.
        </p>
      )}
    </div>
  )
}
