import type { Office3dCab } from './team-office3d-elevator'
import type { Office3dStep } from './team-office3d-trip'

/**
 * Gives back the cab rides a dropped trip booked: its seat in each ride, the ride itself once nobody
 * is left in it, and the empty run that fetched the cab for it. A trip dropped while its rides stayed
 * booked left the cab riding empty and later riders waiting for it (ORCA-1692).
 */
export function office3dCabUnbook(cab: Office3dCab, steps: readonly Office3dStep[]): void {
  for (const step of steps) {
    if (step.kind !== 'ride') {
      continue
    }
    const end = step.start + step.dur
    const i = cab.rides.findIndex(
      (r) => (r.riders ?? 0) > 0 && near(r.start, step.start) && near(r.end, end)
    )
    const ride = cab.rides[i]
    if (!ride) {
      continue
    }
    ride.riders = (ride.riders ?? 1) - 1
    if (ride.riders > 0) {
      continue
    }
    cab.rides.splice(i, 1)
    const fetch = cab.rides.findIndex(
      (r) =>
        !r.riders &&
        r.to === ride.from &&
        ride.open !== undefined &&
        ride.door !== undefined &&
        near(r.end, ride.open - ride.door)
    )
    if (fetch !== -1) {
      cab.rides.splice(fetch, 1)
    }
  }
  cab.freeAt = cab.rides.reduce((free, r) => Math.max(free, r.shut ?? r.end), -Infinity)
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
