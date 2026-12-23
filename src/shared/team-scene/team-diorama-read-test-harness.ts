import type { DioramaAction, DioramaPlotView } from './team-diorama-actions'
import { dioramaBoatAwayOf } from './team-diorama-boat-turns'
import { dioramaAttendCueOf, dioramaCueTripOf, type DioramaCue } from './team-diorama-cues'
import type { DioramaLayout, DioramaPoint } from './team-diorama-layout'
import { dioramaLeadAt } from './team-diorama-lead-at'
import {
  dioramaLeadRoundOf,
  type DioramaLeadRound,
  type DioramaPace
} from './team-diorama-lead-round'
import { dioramaMemberStandsOf } from './team-diorama-member-stands'
import { dioramaWaterGrid } from './team-diorama-nav'
import { dioramaRoadNet } from './team-diorama-roads'
import {
  dioramaStewardBoatsAway,
  dioramaStewardRoundsAway,
  dioramaStewardTripsOf
} from './team-diorama-steward-trips'
import { scene3dStewardRead, scene3dStewardVisits } from './team-scene3d-steward'
import type { TeamSceneInput, TeamSceneStewardMove } from './team-scene-types'

/** What the team shows at a read: who asks, each member's state, and each one's last move. */
export type DioramaReadTeam = {
  asker: string | null
  states: Readonly<Record<string, DioramaAction>>
  moves: Readonly<Record<string, TeamSceneStewardMove>>
}

/**
 * The Figures scene read after read in the clients' own order: the cue with the steward's boats,
 * lines and member stands as they were, then the steward's read that drops a finished visit, then
 * the lead's round and the steward's trips laid as the stage lays them.
 */
export function dioramaReadHarness(args: {
  layout: DioramaLayout
  keys: readonly string[]
  pace: DioramaPace
  post: DioramaPoint
}) {
  const { layout, pace, post } = args
  const roads = dioramaRoadNet(layout)
  const water = dioramaWaterGrid(layout)
  const steward = scene3dStewardVisits()
  let attend: DioramaCue | undefined
  let lead: DioramaLeadRound = { steps: [], total: 0 }
  let trips: ReturnType<typeof dioramaStewardTripsOf> = []
  let stands = new Map<string, DioramaPoint>()
  const inputOf = (team: DioramaReadTeam): TeamSceneInput => ({
    lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
    advisor: null,
    members: args.keys.map((key) => ({
      key,
      name: key,
      characterKey: null,
      activity: key === team.asker ? 'needsYou' : 'working',
      reportId: null,
      mergedPr: null,
      site: { stage: 1, broken: false },
      ...(team.moves[key] ? { steward: team.moves[key] } : {})
    }))
  })
  const standsOf = (team: DioramaReadTeam) =>
    dioramaMemberStandsOf(
      layout,
      new Map(
        args.keys.map((key): [string, DioramaPlotView] => [
          key,
          {
            action: key === team.asker ? 'signal' : (team.states[key] ?? 'build'),
            stage: 2,
            fire: false,
            scaffold: null,
            flag: null,
            play: null
          }
        ])
      )
    )
  const roundOf = (at: Map<string, DioramaPoint>, boatsAt: number) =>
    dioramaLeadRoundOf({
      layout,
      roads,
      water,
      pace,
      stands: at,
      trip: attend
        ? dioramaCueTripOf({ ...attend, from: attend.from ?? '' })
        : { from: null, to: null, start: 0 },
      boatAway: dioramaStewardBoatsAway(steward.visits, boatsAt)
    })
  return {
    steward,
    /** Reads the team at `now`; where the lead was drawn just before and is drawn now, at its stands. */
    read(team: DioramaReadTeam, now: number) {
      // Why the last read's stands: where the lead was drawn is where the last stage put it.
      const was = dioramaLeadAt(roundOf(stands, steward.readAt ?? -Infinity), now).at
      stands = standsOf(team)
      const input = inputOf(team)
      attend =
        dioramaAttendCueOf(
          attend,
          input,
          layout,
          now,
          pace,
          dioramaStewardBoatsAway(steward.visits, now),
          dioramaStewardRoundsAway(steward.visits, now),
          stands
        ) ?? undefined
      scene3dStewardRead(steward, input, now)
      lead = roundOf(stands, now)
      const end = lead.steps.at(-1)
      trips = dioramaStewardTripsOf(
        steward.visits,
        {
          layout,
          roads,
          water,
          pace,
          post,
          stands,
          leadAway: dioramaBoatAwayOf(lead, layout),
          leadSpots: end?.kind === 'hold' ? [end.at] : [],
          lead
        },
        now
      )
      return { was, is: dioramaLeadAt(lead, now).at }
    },
    lead: () => lead,
    trips: () => trips
  }
}
