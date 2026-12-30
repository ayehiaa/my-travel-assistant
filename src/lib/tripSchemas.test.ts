import { describe, it, expect } from 'vitest'
import { ManualTripSchema, SearchTripSchema } from './tripSchemas'
import { MAX_TRIP_LEGS } from './tripLimits'

const manualLegs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    from_airport: i % 2 === 0 ? 'LHR' : 'DOH',
    to_airport:   i % 2 === 0 ? 'DOH' : 'LHR',
    departure_at: `2024-01-${String(i + 1).padStart(2, '0')}`,
  }))

describe('ManualTripSchema leg count', () => {
  it('allows 6 flights in one trip', () => {
    expect(MAX_TRIP_LEGS).toBe(6)
    const r = ManualTripSchema.safeParse({ source: 'manual', trip_type: 'multi_city', legs: manualLegs(6) })
    expect(r.success).toBe(true)
  })

  it('accepts a 4-flight London → Doha → Cairo → Doha → London trip', () => {
    const r = ManualTripSchema.safeParse({
      source: 'manual', trip_type: 'multi_city',
      legs: [
        { from_airport: 'LHR', to_airport: 'DOH', departure_at: '2023-04-01' },
        { from_airport: 'DOH', to_airport: 'CAI', departure_at: '2023-04-08' },
        { from_airport: 'CAI', to_airport: 'DOH', departure_at: '2023-04-15' },
        { from_airport: 'DOH', to_airport: 'LHR', departure_at: '2023-04-16' },
      ],
    })
    expect(r.success).toBe(true)
  })

  it('rejects 7 flights and a single flight', () => {
    expect(ManualTripSchema.safeParse({ source: 'manual', trip_type: 'multi_city', legs: manualLegs(7) }).success).toBe(false)
    expect(ManualTripSchema.safeParse({ source: 'manual', trip_type: 'multi_city', legs: manualLegs(1) }).success).toBe(false)
  })
})

describe('SearchTripSchema leg count', () => {
  const leg = { from_airport: 'LHR', to_airport: 'DOH', airline: 'BA', flight_number: 'BA123',
                departure_at: '2024-01-01T09:00:00', arrival_at: '2024-01-01T18:00:00' }
  it('allows up to 6 and rejects 7', () => {
    expect(SearchTripSchema.safeParse({ source: 'search', trip_type: 'multi_city', legs: Array(6).fill(leg) }).success).toBe(true)
    expect(SearchTripSchema.safeParse({ source: 'search', trip_type: 'multi_city', legs: Array(7).fill(leg) }).success).toBe(false)
  })
})
