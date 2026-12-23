import { describe, expect, it } from 'vitest'
import { office3dCabUnbook } from './team-office3d-cab-unbook'
import { bookOffice3dCab, office3dCab, office3dCabFloorAt } from './team-office3d-elevator'
import { office3dQueued, office3dQueueTrial, type Office3dQueue } from './team-office3d-planner'

// ORCA-1692 review F4, F5: a trial trip given back after a clash gives back all it booked.
describe('a 3D Office trial trip given back after a clash', () => {
  it('gives back its places in the call-panel lines, so the next in line presses the panel', () => {
    const queue: Office3dQueue = new Map()
    expect(office3dQueued(queue)(2, 9)).toBe(0)
    const trial = office3dQueueTrial(queue)
    expect(trial.queued(0, 10)).toBe(0)
    expect(trial.queued(2, 10)).toBe(1)
    trial.giveBack()
    expect(office3dQueued(queue)(0, 11)).toBe(0)
    expect(office3dQueued(queue)(2, 11)).toBe(1)
  })

  it('gives back the empty run that fetched the cab, so the re-plan starts from where it rests', () => {
    const cab = office3dCab(0)
    const booked = bookOffice3dCab(cab, 2, 0, 10)
    expect(cab.rides.map((r) => [r.from, r.to, r.riders ?? 0])).toEqual([
      [0, 2, 0],
      [2, 0, 1]
    ])
    office3dCabUnbook(cab, [
      { kind: 'ride', start: booked.depart, dur: booked.arrive - booked.depart }
    ])
    expect(cab.rides).toEqual([])
    const again = bookOffice3dCab(cab, 2, 0, 30)
    expect(office3dCabFloorAt(cab, 25)).toBe(0)
    expect(cab.rides[0]).toMatchObject({ from: 0, to: 2 })
    expect(cab.rides[0]!.start).toBeGreaterThanOrEqual(30 - 1e-6)
    expect(again.arrive).toBeGreaterThan(30)
  })
})
