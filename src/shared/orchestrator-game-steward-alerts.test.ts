import { describe, expect, it } from 'vitest'

import {
  emptyGameLeadAlertMemory,
  gameLeadAlertsOf,
  newGameLeadAlertsOf,
  type GameLeadAlertInput
} from './orchestrator-game-lead-alerts'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import type { GameMemberSteward, GameStewardDecision } from './orchestrator-game-member-steward'
import type { GameAgent } from './orchestrator-game-state'

const NOW = Date.parse('2026-11-30T20:00:00Z')
const sonnet = { model: 'claude-sonnet-5-5', effort: 'medium' }
const opus = { model: 'claude-opus-5-5', effort: 'high' }

const decision = (over: Partial<GameStewardDecision> = {}): GameStewardDecision => ({
  at: 1,
  moment: 'edit',
  phase: 'implement',
  from: sonnet,
  to: opus,
  applied: true,
  source: 'plan',
  why: 'editing code',
  ...over
})

const steward = (over: Partial<GameMemberSteward> = {}): GameMemberSteward => ({
  session: 's1',
  ticket: 'ORCA-12',
  model: 'claude-opus-5-5',
  effort: 'high',
  phase: 'implement',
  plan: 'plan',
  standDown: null,
  pinned: { model: false, effort: false },
  stepsSeen: 3,
  decisions: [decision()],
  ...over
})

const offPlan = (over: Partial<GameStewardDecision> = {}) =>
  steward({
    decisions: [
      decision(),
      decision({ at: 2, source: 'haiku', why: 'tests keep failing', ...over })
    ]
  })

const member = (ticket: string, over: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: `p-${ticket}`,
  displayName: `${ticket} work`,
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: `term_${ticket}`,
  ...over
})

const stateOf = (agents: GameAgent[]): GameLeadAlertInput => ({
  agents,
  lead: { ...DEFAULT_GAME_LEAD, cap: 6 },
  project: { reviews: null, todo: null }
})

const offPlanLinesOf = (agents: GameAgent[]) =>
  gameLeadAlertsOf(stateOf(agents), emptyGameLeadAlertMemory(), NOW)
    .map((one) => one.line)
    .filter((line) => line.includes('off the plan'))

describe('a member off its plan reaches the lead (ORCA-1387)', () => {
  it('gives the lead one line naming the phase, the pick and why', () => {
    expect(offPlanLinesOf([member('ORCA-12', { steward: offPlan() })])).toEqual([
      'ORCA-12 off the plan: implement on Opus 5.5 · high, haiku: tests keep failing'
    ])
  })

  it('counts a floored plan pick as off the plan, as the Team card does', () => {
    const floored = offPlan({ source: 'plan', isFloored: true, why: 'quota floor' })
    expect(offPlanLinesOf([member('ORCA-12', { steward: floored })])).toHaveLength(1)
  })

  it('gives none while it follows its plan, has none, stands down, or its host sends no steward', () => {
    expect(
      offPlanLinesOf([
        member('ORCA-1', { steward: steward() }),
        member('ORCA-2', { steward: { ...offPlan(), plan: 'none' } }),
        member('ORCA-3', { steward: { ...offPlan(), standDown: 'router' } }),
        member('ORCA-4')
      ])
    ).toEqual([])
  })

  it('names a remote member and one with no ticket, as a folder workspace has', () => {
    const remote = member('ORCA-7', {
      steward: offPlan(),
      remote: { host: 'm1', environmentId: 'env-m1', stateKnown: true }
    })
    const folder = member('x', {
      paneKey: 'p-folder',
      displayName: 'notes',
      steward: { ...offPlan(), ticket: null }
    })
    expect(offPlanLinesOf([remote, folder])).toEqual([
      'ORCA-7 off the plan: implement on Opus 5.5 · high, haiku: tests keep failing',
      'notes off the plan: implement on Opus 5.5 · high, haiku: tests keep failing'
    ])
  })

  it('prints once per phase while it holds, and again when it leaves its plan in a later phase', () => {
    const printed = new Set<string>()
    const memory = emptyGameLeadAlertMemory()
    const watch = (s: GameMemberSteward) =>
      newGameLeadAlertsOf(
        gameLeadAlertsOf(stateOf([member('ORCA-12', { steward: s })]), memory, NOW),
        printed
      )
        .map((one) => one.line)
        .filter((line) => line.includes('off the plan'))
    expect(watch(offPlan())).toHaveLength(1)
    expect(watch(offPlan())).toEqual([])
    expect(watch({ ...offPlan({ phase: 'review' }), phase: 'review' })).toEqual([
      'ORCA-12 off the plan: review on Opus 5.5 · high, haiku: tests keep failing'
    ])
  })
})
