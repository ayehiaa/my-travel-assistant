// Long-term residence window shown on the dashboard next to the 12-month
// / 90-day counter. UK naturalisation uses either a 3-year route (e.g. spouse
// of a British citizen: at most 270 days abroad) or the standard 5-year route
// (at most 450 days abroad).

export type RouteYears = 3 | 5

export const ROUTE_ALLOWANCE_DAYS: Record<RouteYears, number> = { 3: 270, 5: 450 }

export const DEFAULT_ROUTE_YEARS: RouteYears = 5

export const ROUTE_MIGRATION_WARNING =
  'Run supabase/apply_residence_route.sql in Supabase to save this setting.'

// Reads the stored value; anything unexpected (null, missing column) → 5.
export function readRouteYears(value: unknown): RouteYears {
  return value === 3 || value === '3' ? 3 : DEFAULT_ROUTE_YEARS
}

export function routeAllowanceDays(years: RouteYears): number {
  return ROUTE_ALLOWANCE_DAYS[years]
}
