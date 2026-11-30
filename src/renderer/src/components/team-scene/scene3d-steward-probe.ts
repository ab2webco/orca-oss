import type { Scene3dStewardVisits } from '../../../../shared/team-scene/team-scene3d-steward'
import type { Scene3dStewardSays } from './team-scene3d-steward-actor'

// Why: diagnostic for the m1 run of #1539 (ORCA-1386), read only by the steward spec's failure
// message; this file comes out before the PR is queued.
type Counts = {
  born: number
  calls: number
  drawn: number
  onScreen: 'unknown' | 'yes' | 'no'
  said: string
}
const counts = new WeakMap<HTMLElement, Counts>()
let canvases = 0

/** Stamps `el` with the steward's visits, the frames called and drawn, and what it last said. */
export function scene3dStewardProbe(el: HTMLElement, visits: Scene3dStewardVisits) {
  const c = counts.get(el) ?? {
    born: ((canvases += 1), performance.now()),
    calls: 0,
    drawn: 0,
    onScreen: 'unknown',
    said: 'none'
  }
  counts.set(el, c)
  const stamp = () => {
    const v = visits.visits.map((one) => `${one.key}@${one.start.toFixed(1)}`).join(',')
    el.dataset.scene3dSteward = `canvases=${canvases} age=${((performance.now() - c.born) / 1000).toFixed(1)}s visits=[${v}] calls=${c.calls} drawn=${c.drawn} onScreen=${c.onScreen} said=${c.said}`
  }
  stamp()
  return {
    call: () => {
      c.calls += 1
      stamp()
    },
    drawn: (said: Scene3dStewardSays | null, t: number) => {
      c.drawn += 1
      if (said) {
        c.said = `${said.x},${said.top},${said.feet}@${t.toFixed(1)}`
      }
      stamp()
    },
    onScreen: (on: boolean | undefined) => {
      c.onScreen = on === undefined ? 'unknown' : on ? 'yes' : 'no'
      stamp()
    }
  }
}
