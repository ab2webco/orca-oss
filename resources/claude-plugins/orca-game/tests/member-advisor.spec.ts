import { afterEach, describe, expect, it } from 'vitest'

import { parseGameState } from '../hooks/game-state'
import { setGameLocale } from '../hooks/game-strings'
import { memberAdvisorLinesOf } from '../hooks/member-advisor'
import type { GameMemberAdvisor } from '../types'

afterEach(() => setGameLocale('en'))

const stateWith = (agent: Record<string, unknown>) =>
  JSON.stringify({
    agents: [
      {
        paneKey: 'tab-1:m',
        displayName: 'CIN-5',
        agentType: 'claude',
        state: 'working',
        toolName: null,
        isLeader: false,
        isMember: true,
        ...agent
      }
    ]
  })

const SWITCHED: GameMemberAdvisor = {
  model: 'Sonnet 5.5',
  effort: 'high',
  pinned: { model: true, effort: false },
  previous: { model: 'Opus 5.5', effort: 'high' }
}

describe("a member's Jev on its card", () => {
  it('keeps what Orca says Jev has the member on, and drops a malformed one', () => {
    expect(parseGameState(stateWith({ advisor: SWITCHED }))?.agents[0]?.advisor).toEqual(SWITCHED)
    const odd = { model: 'Opus 5.5', effort: 3, pinned: 'yes', previous: 'x' }
    expect(parseGameState(stateWith({ advisor: odd }))?.agents[0]?.advisor).toEqual({
      model: 'Opus 5.5',
      effort: null,
      pinned: { model: false, effort: false }
    })
    for (const advisor of ['opus', { model: 7 }, null]) {
      expect(parseGameState(stateWith({ advisor }))?.agents[0]?.advisor).toBeUndefined()
    }
    expect(parseGameState(stateWith({}))?.agents[0]?.advisor).toBeUndefined()
  })

  it('keeps the model and effort Orca launched the member on, and drops a malformed one', () => {
    const launch = { model: 'Opus 5.5', effort: 'high' }
    expect(parseGameState(stateWith({ launch }))?.agents[0]?.launch).toEqual(launch)
    expect(parseGameState(stateWith({ launch: { model: 'Opus 5.5' } }))?.agents[0]?.launch).toEqual(
      { model: 'Opus 5.5', effort: null }
    )
    for (const odd of ['opus', { model: 7 }, { model: null, effort: null }, null]) {
      expect(parseGameState(stateWith({ launch: odd }))?.agents[0]?.launch).toBeUndefined()
    }
  })

  it('names the model, the effort and the pin, then the latest switch on its own line', () => {
    expect(memberAdvisorLinesOf(SWITCHED, 80)).toEqual([
      '◆ Jev Sonnet 5.5·high · model pinned',
      '↳ Opus 5.5 → Sonnet 5.5'
    ])
    expect(memberAdvisorLinesOf({ ...SWITCHED, previous: undefined }, 80)).toEqual([
      '◆ Jev Sonnet 5.5·high · model pinned'
    ])
    expect(
      memberAdvisorLinesOf({ ...SWITCHED, pinned: { model: false, effort: false } }, 80)
    ).toEqual(['◆ Jev Sonnet 5.5·high', '↳ Opus 5.5 → Sonnet 5.5'])
  })

  it('a switch names only what changed', () => {
    const effort = { ...SWITCHED, effort: 'low', previous: { model: 'Sonnet 5.5', effort: 'high' } }
    expect(memberAdvisorLinesOf(effort, 80)[1]).toBe('↳ high → low')
    const both = { ...SWITCHED, previous: { model: 'Opus 5.5', effort: 'max' } }
    expect(memberAdvisorLinesOf(both, 80)[1]).toBe('↳ Opus 5.5·max → Sonnet 5.5·high')
    const same = { ...SWITCHED, previous: { model: 'Sonnet 5.5', effort: 'high' } }
    expect(memberAdvisorLinesOf(same, 80)).toHaveLength(1)
  })

  it('drops Jev’s name, then the pin, and leaves the model whole for the card to wrap', () => {
    expect(memberAdvisorLinesOf(SWITCHED, 34)[0]).toBe('◆ Sonnet 5.5·high · model pinned')
    expect(memberAdvisorLinesOf(SWITCHED, 20)).toEqual([
      '◆ Sonnet 5.5·high',
      '↳ Opus 5.5 → Sonnet 5.5'
    ])
    expect(memberAdvisorLinesOf(SWITCHED, 10)).toEqual([
      '◆ Sonnet 5.5·high',
      '↳ Opus 5.5 → Sonnet 5.5'
    ])
  })

  it('says nothing for a Jev that names neither a model nor an effort', () => {
    const quiet = { model: null, effort: null, pinned: { model: true, effort: true } }
    expect(memberAdvisorLinesOf(quiet, 80)).toEqual([])
  })

  it('speaks the session language', () => {
    setGameLocale('es')
    expect(
      memberAdvisorLinesOf({ ...SWITCHED, pinned: { model: true, effort: true } }, 80)[0]
    ).toBe('◆ Jev Sonnet 5.5·high · modelo y esfuerzo fijados')
  })
})

describe('member card detail from a newer Jev report', () => {
  const DETAILED: GameMemberAdvisor = {
    model: 'Sonnet 5.5',
    effort: 'high',
    pinned: { model: false, effort: false },
    line: 'Refactoring the parser',
    skill: 'review',
    tool: 'Edit',
    hold: 'waiting on CI',
    confidence: '0.82',
    routedModel: 'Haiku 5.5',
    sessionModel: 'Opus 5.5'
  }

  it('keeps the detail fields through the game state', () => {
    expect(parseGameState(stateWith({ advisor: DETAILED }))?.agents[0]?.advisor).toEqual(DETAILED)
  })

  it("draws each detail field on the card, after Jev's model row", () => {
    expect(memberAdvisorLinesOf(DETAILED, 80)).toEqual([
      '◆ Jev Sonnet 5.5·high',
      '› Refactoring the parser',
      '⚙ review · Edit',
      '⏸ waiting on CI',
      'confidence 0.82',
      '↝ routed Haiku 5.5',
      'session Opus 5.5'
    ])
  })

  it('draws no detail row for a version 1 report', () => {
    const v1: GameMemberAdvisor = {
      model: 'Sonnet 5.5',
      effort: 'high',
      pinned: { model: false, effort: false }
    }
    expect(memberAdvisorLinesOf(v1, 80)).toEqual(['◆ Jev Sonnet 5.5·high'])
  })
})

// Why (ORCA-933): a member without Jev must say whose word its model is, never read as "no model".
describe("a Jev-less member's launch keeps where its model came from", () => {
  it('keeps the source a state carries, and drops one this build cannot read', () => {
    const launchOf = (launch: unknown) => parseGameState(stateWith({ launch }))?.agents[0]?.launch
    expect(launchOf({ model: 'Opus 5.5', effort: null, source: 'session' })).toEqual({
      model: 'Opus 5.5',
      effort: null,
      source: 'session'
    })
    expect(launchOf({ model: 'Opus 5.5', effort: null, source: 'guess' })).toEqual({
      model: 'Opus 5.5',
      effort: null
    })
  })
})
