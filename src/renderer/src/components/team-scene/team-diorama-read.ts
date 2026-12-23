import {
  dioramaPlotViewOf,
  type DioramaPlotView
} from '../../../../shared/team-scene/team-diorama-actions'
import {
  dioramaAttendCueOf,
  dioramaCuesLive,
  dioramaCuesOf,
  dioramaIslandCuesOf,
  type DioramaCue
} from '../../../../shared/team-scene/team-diorama-cues'
import type { DioramaBoatAway } from '../../../../shared/team-scene/team-diorama-boat-turns'
import type {
  DioramaPace,
  DioramaLeadRound
} from '../../../../shared/team-scene/team-diorama-lead-round'
import type { DioramaLayout, DioramaPoint } from '../../../../shared/team-scene/team-diorama-layout'
import { teamSceneEventsBetween } from '../../../../shared/team-scene/team-scene-events'
import { dioramaMemberStandsOf } from '../../../../shared/team-scene/team-diorama-member-stands'
import {
  dioramaStewardBoatsAway,
  dioramaStewardRoundsAway
} from '../../../../shared/team-scene/team-diorama-steward-trips'
import type { Scene3dStewardVisit } from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'

// Why shared: the panel and the phone's WebView read the team the same way, read after read.

/** Each member's plot, the free ones spread over fishing, farming and chopping by their order. */
export function dioramaViewsOf(input: TeamSceneInput): Map<string, DioramaPlotView> {
  const out = new Map<string, DioramaPlotView>()
  let idle = 0
  for (const m of input.members) {
    const view = dioramaPlotViewOf(m, idle)
    if (view.action === 'idle') {
      idle += 1
    }
    out.set(m.key, view)
  }
  return out
}

/** What one diorama remembers between reads to tell what just happened. */
export type DioramaMoments = {
  seen: TeamSceneInput | null
  islands: string[] | null
  cues: DioramaCue[]
}

export const dioramaMoments = (): DioramaMoments => ({ seen: null, islands: null, cues: [] })

/**
 * The cues to play after a read at `now`: the team's moments since the last read, then a new
 * machine's rise, so its members step out once its island stands. Under reduced motion, none.
 */
export function dioramaCuesAfter(
  moments: DioramaMoments,
  input: TeamSceneInput,
  layout: DioramaLayout,
  now: number,
  reduced: boolean,
  pace: DioramaPace,
  /** The steward's boats away at `now`, which the lead's trip waits for. */
  boatAway: readonly DioramaBoatAway[],
  /** The steward's lines under way at `now`, which the lead keeps off. */
  stewardRounds: readonly DioramaLeadRound[],
  /** Where each member stands as the stage draws it. */
  stands: ReadonlyMap<string, DioramaPoint>
): DioramaCue[] {
  const events = teamSceneEventsBetween(moments.seen, input)
  const added = [
    ...dioramaCuesOf(events, now),
    ...dioramaIslandCuesOf(moments.islands, layout.islands, now)
  ]
  moments.seen = input
  moments.islands = layout.islands.map((island) => island.key)
  const live = dioramaCuesLive(moments.cues, added, now)
  // Why kept like a moment: the lead's walk to an asker started at the read that saw it ask.
  const attend = dioramaAttendCueOf(
    live.find((c) => c.kind === 'attend'),
    input,
    layout,
    now,
    pace,
    boatAway,
    stewardRounds,
    stands
  )
  const others = live.filter((c) => c.kind !== 'attend')
  moments.cues = reduced ? [] : attend ? [...others, attend] : others
  return moments.cues
}

/**
 * The cues after a read, with the steward's boats and lines at `now` and where each member
 * stands. Why one call for both clients: the phone left the stands out and its lead still jumped
 * after the panel's was fixed (review F2).
 */
export function dioramaReadCues(
  moments: DioramaMoments,
  input: TeamSceneInput,
  layout: DioramaLayout,
  now: number,
  reduced: boolean,
  pace: DioramaPace,
  visits: readonly Scene3dStewardVisit[]
): DioramaCue[] {
  return dioramaCuesAfter(
    moments,
    input,
    layout,
    now,
    reduced,
    pace,
    dioramaStewardBoatsAway(visits, now),
    dioramaStewardRoundsAway(visits, now),
    dioramaMemberStandsOf(layout, dioramaViewsOf(input))
  )
}
