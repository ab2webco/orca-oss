import { describe, expect, it } from 'vitest'

import { daylightAt, duskOf, hourOf, nightnessOf } from '../hooks/hd-daylight'

const NOON_BOGOTA = Date.UTC(2026, 9, 16, 17, 0)

describe('day and night', () => {
  it('reads the hour on the project’s clock, or the machine’s', () => {
    expect(hourOf(NOON_BOGOTA, 'America/Bogota')).toBe(12)
    expect(hourOf(NOON_BOGOTA, 'Asia/Tokyo')).toBe(2)
    expect(hourOf(Date.UTC(2026, 9, 16, 17, 30), 'UTC')).toBe(17.5)
    const local = new Date(NOON_BOGOTA)
    expect(hourOf(NOON_BOGOTA, 'local')).toBe(local.getHours() + local.getMinutes() / 60)
    expect(hourOf(NOON_BOGOTA, 'Mars/Olympus')).toBe(hourOf(NOON_BOGOTA, 'local'))
  })

  it('is dark from 19 to 5, light from 7 to 17, and orange around 6 and 18', () => {
    expect(nightnessOf(12)).toBe(0)
    expect(nightnessOf(22)).toBe(1)
    expect(nightnessOf(18)).toBe(0.5)
    expect(duskOf(18)).toBe(1)
    expect(duskOf(12)).toBe(0)
    expect(daylightAt(22)).toEqual({ night: 1, dusk: 0, hour: 22 })
  })
})
