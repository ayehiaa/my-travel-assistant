'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/context/ToastContext'
import { ROUTE_ALLOWANCE_DAYS, type RouteYears } from '@/lib/residenceRoute'

const OPTIONS: RouteYears[] = [3, 5]

export default function ResidenceRouteSettings({ initialYears }: { initialYears: RouteYears }) {
  const [years, setYears] = useState<RouteYears>(initialYears)
  const [saving, setSaving] = useState(false)
  const toast = useToast()
  const router = useRouter()

  async function choose(next: RouteYears) {
    if (next === years || saving) return
    const previous = years
    setYears(next)
    setSaving(true)
    try {
      const res = await fetch('/api/settings/residence-route', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ years: next }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(typeof body.error === 'string' ? body.error : 'Failed to save')
      }
      toast(`Using the ${next}-year route (${ROUTE_ALLOWANCE_DAYS[next]} days)`, 'success')
      router.refresh()
    } catch (e) {
      setYears(previous)
      toast(e instanceof Error ? e.message : 'Failed to save', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ marginTop: 20, paddingTop: 18, borderTop: '1px solid var(--rule)' }}>
      <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 8 }}>Long-term route</div>
      <div role="radiogroup" aria-label="Long-term route" style={{ display: 'inline-flex', background: 'var(--paper-3)', borderRadius: 999, padding: 3 }}>
        {OPTIONS.map(opt => {
          const on = opt === years
          return (
            <button
              key={opt}
              role="radio"
              aria-checked={on}
              disabled={saving}
              onClick={() => choose(opt)}
              style={{
                border: 'none', borderRadius: 999, padding: '8px 16px',
                fontSize: 13, fontWeight: 600, fontFamily: 'var(--sans)',
                cursor: saving ? 'default' : 'pointer',
                background: on ? 'var(--blue-700)' : 'transparent',
                color: on ? 'white' : 'var(--ink-3)',
              }}
            >
              {opt} years · {ROUTE_ALLOWANCE_DAYS[opt]} days
            </button>
          )
        })}
      </div>
      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 8, lineHeight: 1.5 }}>
        The dashboard also counts days outside the UK for the {years} years ending on your reference date,
        against {ROUTE_ALLOWANCE_DAYS[years]} days. Most applications use 5 years; some, such as citizenship
        as the spouse of a British citizen, use 3.
      </div>
    </div>
  )
}
