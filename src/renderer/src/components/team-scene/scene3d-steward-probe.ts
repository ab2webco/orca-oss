import type { Scene3dStewardVisits } from '../../../../shared/team-scene/team-scene3d-steward'
import { teamSceneEventsBetween } from '../../../../shared/team-scene/team-scene-events'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { scene3dStewardKept } from './Scene3dStewardLine'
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

// The m1 input log (inputs only): what the panel's note and the 3D read each saw.
type Model = {
  members: readonly { name: string; steward?: { steps: readonly { at: number }[] } }[]
}
const models = new WeakMap<TeamSceneInput, Model>()
const log = {
  panelMounts: 0,
  loading: 0,
  mounts: [] as string[],
  note: { confirmed: 0, unconfirmed: 0, first: '', last: '', diffs: [] as string[] },
  read: { confirmed: 0, unconfirmed: 0, first: '', last: '', diffs: [] as string[] }
}
const publish = () => {
  const side = (s: typeof log.note) =>
    `confirmed=${s.confirmed} unconfirmed=${s.unconfirmed} first={${s.first}} last={${s.last}} diffs=[${s.diffs.join(' ')}]`
  document.documentElement.dataset.scene3dStewardLog = `panelMounts=${log.panelMounts} loading=${log.loading} droppedUpdating=0 mounts=[${log.mounts.join(' ')}] note: ${side(log.note)} read: ${side(log.read)}`
}

/** Called in render: ties a scene input to the model it came from, for Peach's decisions. */
export const scene3dProbeModel = (input: TeamSceneInput, model: Model): void => {
  models.set(input, model)
}
export const scene3dProbePanelMount = (): void => {
  log.panelMounts += 1
  publish()
}
export const scene3dProbeLoading = (): void => {
  log.loading += 1
  publish()
}

const peachOf = (input: TeamSceneInput): string => {
  const m = input.members.find((one) => one.name.startsWith('Peach'))
  const card = models.get(input)?.members.find((one) => one.name.startsWith('Peach'))
  const steps = card?.steward?.steps
  const decisions =
    steps === undefined ? 'unknown' : `${steps.length}@${steps.at(-1)?.at ?? 'none'}`
  return m
    ? `key=${m.key} at=${m.steward?.at ?? 'none'} to=${m.steward?.to ?? 'none'} decisions=${decisions} members=${input.members.length}`
    : `peach=absent decisions=${decisions} members=${input.members.length}`
}

/** Called just before the note or the read: what it is about to compare, changing nothing. */
export function scene3dProbeInput(who: 'note' | 'read', input: TeamSceneInput): void {
  // Why caught: a diagnostic must never break the scene it watches.
  try {
    const s = log[who]
    s[input.unconfirmed ? 'unconfirmed' : 'confirmed'] += 1
    const seen = peachOf(input)
    s.first ||= seen
    s.last = seen
    const kinds = teamSceneEventsBetween(scene3dStewardKept.last, input).map(
      (e) => `${e.kind}:${'key' in e ? e.key : ''}`
    )
    s.diffs = [...s.diffs, `[${kinds.join(',')}]`].slice(-5)
    publish()
  } catch (e) {
    log[who].diffs.push(`probe-error:${String(e)}`)
  }
}

/** Called once as a 3D scene mounts: the pending moves and the visits, each start against now. */
export function scene3dProbeMount(now: number): void {
  try {
    const at = (list: readonly { key: string; start: number }[]) =>
      list.map((one) => `${one.key}${(one.start - now).toFixed(1)}`).join(',')
    log.mounts.push(
      `pending=[${at(scene3dStewardKept.pending)}] visits=[${at(scene3dStewardKept.visits)}]`
    )
    publish()
  } catch (e) {
    log.mounts.push(`probe-error:${String(e)}`)
  }
}
