import { describe, it, expect } from 'vitest'
import { readRouteYears, routeAllowanceDays } from './residenceRoute'

describe('readRouteYears', () => {
  it('reads 3 and defaults everything else to 5', () => {
    expect(readRouteYears(3)).toBe(3)
    expect(readRouteYears('3')).toBe(3)
    expect(readRouteYears(5)).toBe(5)
    expect(readRouteYears(null)).toBe(5)
    expect(readRouteYears(undefined)).toBe(5)
    expect(readRouteYears(4)).toBe(5)
  })
})

describe('routeAllowanceDays', () => {
  it('is 270 days for 3 years and 450 for 5 years', () => {
    expect(routeAllowanceDays(3)).toBe(270)
    expect(routeAllowanceDays(5)).toBe(450)
  })
})
