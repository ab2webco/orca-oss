import type { Office3dCab } from './team-office3d-elevator'
import type { Office3dStep } from './team-office3d-trip'

/**
 * Gives back the cab rides a trial trip just booked: its seat in each ride and, while they are the
 * last ones, the ride once nobody is left in it and the empty run that fetched the cab for it.
 * Why only from the end: the cab is drawn as each ride starting where the one before ended, so a
 * ride taken out of the middle made it jump a storey (ORCA-1692).
 */
export function office3dCabUnbook(cab: Office3dCab, steps: readonly Office3dStep[]): void {
  for (let k = steps.length - 1; k >= 0; k--) {
    const step = steps[k]!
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
    if (ride.riders > 0 || i !== cab.rides.length - 1) {
      continue
    }
    cab.rides.pop()
    const fetch = cab.rides.at(-1)
    if (
      fetch &&
      !fetch.riders &&
      fetch.to === ride.from &&
      ride.open !== undefined &&
      ride.door !== undefined &&
      near(fetch.end, ride.open - ride.door)
    ) {
      cab.rides.pop()
    }
  }
  cab.freeAt = cab.rides.reduce((free, r) => Math.max(free, r.shut ?? r.end), -Infinity)
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
