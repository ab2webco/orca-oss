import { afterEach, describe, expect, it } from 'vitest'

import { advisorCardOf } from '../hooks/advisor-card-rows'
import { advisorDecisionsOf, type AdvisorSeen } from '../hooks/advisor-decisions'
import { advisorOf, type Advisor } from '../hooks/allies'
import { REFEREE } from '../hooks/advisor-art'
import { setGameLocale } from '../hooks/game-strings'
import type { AdvisorLogEntry } from '../types'

afterEach(() => setGameLocale('en'))

// Jev's AdvisorState as it publishes it (orca-jev-mod-skills src/core/advisor_state.ts).
const JEV_VALUE = {
  version: 1,
  locale: 'es',
  line: 'jev · 2 agentes',
  model: 'Opus 5.5',
  modelId: 'claude-opus-5-5',
  effort: 'high',
  subagents: [],
  ci: [],
  notices: []
}

const jev = (subagents: unknown[] = []): Advisor => {
  const advisor = advisorOf({ ...JEV_VALUE, subagents })
  if (advisor === null) {
    throw new Error('not a Jev value')
  }
  return advisor
}

const entry = (key: string, patch: Partial<AdvisorLogEntry> = {}): AdvisorLogEntry => ({
  key,
  id: key,
  title: `Task ${key}`,
  model: 'Sonnet 5',
  effort: 'medium',
  verdict: 'Sonnet basta',
  gesture: 'lowered',
  at: 1,
  ...patch
})

const MEMBER = { isLead: false }

describe('advisorCardOf', () => {
  it("names the advisor in the session language, with Jev's line", () => {
    setGameLocale('es')
    const card = advisorCardOf(REFEREE, jev(), [], MEMBER)
    expect(card.name).toBe('Árbitro')
    expect(card.line).toBe('jev · 2 agentes')
  })

  it('lists the main model first, then the logged decisions with their verdict, newest last', () => {
    const card = advisorCardOf(
      REFEREE,
      jev(),
      [
        entry('a1', { gesture: 'approved', verdict: 'igual', model: null, effort: null }),
        entry('a2'),
        entry('main', {
          id: null,
          title: null,
          model: 'Sonnet 5',
          effort: 'low',
          verdict: '',
          gesture: 'approved'
        })
      ],
      MEMBER
    )
    expect(card.rows.map((one) => one.text)).toEqual([
      '★ main conversation · Opus 5.5·high',
      '↳ Task a1 · igual',
      '↳ Task a2 · Sonnet 5·medium · Sonnet basta'
    ])
    expect(card.rows.map((one) => one.gesture)).toEqual(['approved', 'approved', 'lowered'])
  })

  it('names a subagent row by its id when its title is missing, never as the main conversation', () => {
    const card = advisorCardOf(
      REFEREE,
      jev(),
      [
        entry('a1', {
          id: 'a1',
          title: null,
          model: 'Sonnet 5',
          effort: 'medium',
          verdict: 'Sonnet basta'
        })
      ],
      MEMBER
    )
    expect(card.rows.map((one) => one.text)).toEqual([
      '★ main conversation · Opus 5.5·high',
      '↳ a1 · Sonnet 5·medium · Sonnet basta'
    ])
  })

  // The lead pane of 2026-10-18: Jev's router lowered one turn to Haiku 5.5, then went back to Opus.
  it('keeps one row for the lead, on the model it runs now, after Jev moved it and back', () => {
    const value = (model: string, modelId: string, effort: string) =>
      advisorOf({ ...JEV_VALUE, model, modelId, effort })
    const opus = value('Opus 5.5', 'claude-opus-5-5', 'high')
    const haiku = value('Haiku 5.5', 'claude-haiku-5-5', 'medium')
    let seen: AdvisorSeen | null = null
    let log: AdvisorLogEntry[] = []
    for (const [at, advisor] of [opus, haiku, opus].entries()) {
      if (advisor === null) {
        throw new Error('not a Jev value')
      }
      const next = advisorDecisionsOf(seen, advisor)
      seen = next.seen
      const fresh = next.decisions.map((one) => ({ ...one, at }))
      const keys = new Set(fresh.map((one) => one.key))
      log = [...log.filter((one) => !keys.has(one.key)), ...fresh]
    }
    const card = advisorCardOf(REFEREE, opus ?? jev(), log, { isLead: true })
    expect(card.rows.map((one) => one.text)).toEqual(['★ lead · Opus 5.5·high'])
  })

  it("lists each live member under the lead with what it runs, Jev's when it reports", () => {
    const card = advisorCardOf(REFEREE, jev(), [], {
      isLead: true,
      members: [
        { key: 'tab-2:a', name: 'ORCA-609', model: 'Opus 5.5·high', isJev: false },
        { key: 'tab-3:b', name: 'ORCA-626', model: 'Sonnet 5.5·high', isJev: true },
        { key: 'tab-4:c', name: 'ORCA-625', model: null, isJev: false }
      ]
    })
    expect(card.rows.map((one) => one.text)).toEqual([
      '★ lead · Opus 5.5·high',
      '◇ ORCA-609 · Opus 5.5·high',
      '◆ ORCA-626 · Sonnet 5.5·high',
      '◇ ORCA-625'
    ])
  })

  it('names the main row the main conversation outside a lead pane', () => {
    const card = advisorCardOf(REFEREE, jev(), [], MEMBER)
    expect(card.rows.map((one) => one.text)).toEqual(['★ main conversation · Opus 5.5·high'])
  })

  it('poses as the latest decision, and idle with none or one without a gesture', () => {
    expect(
      advisorCardOf(REFEREE, jev(), [entry('a1'), entry('a2', { gesture: 'raised' })], MEMBER).pose
    ).toBe('raised')
    expect(advisorCardOf(REFEREE, jev(), [entry('a1', { gesture: null })], MEMBER).pose).toBeNull()
    expect(advisorCardOf(REFEREE, jev(), [], MEMBER).pose).toBeNull()
  })

  it('falls back to the agents running now when nothing is logged yet', () => {
    const card = advisorCardOf(
      REFEREE,
      jev([
        {
          id: 'a1',
          type: 'general-purpose',
          title: 'Write docs',
          branch: null,
          worktree: null,
          model: 'Haiku 4.5',
          effort: null,
          status: 'running',
          why: 'measuring',
          verdict: 'midiendo'
        }
      ]),
      [],
      MEMBER
    )
    expect(card.rows.map((one) => one.text)).toEqual([
      '★ main conversation · Opus 5.5·high',
      '↳ Write docs · Haiku 4.5 · midiendo'
    ])
    expect(card.rows[1]?.gesture).toBe('unsure')
  })

  it('draws each CI run and the latest notice Jev publishes, as the band strip does', () => {
    const advisor = advisorOf({
      ...JEV_VALUE,
      ci: [
        { id: 'c1', status: 'success', text: 'CI main (abc1234) paso en 22 min' },
        { id: 'c2', status: 'watching', text: 'CI feat/x (def5678) 3/5' }
      ],
      notices: [
        { id: 'n1', level: 'info', text: 'old notice' },
        { id: 'n2', level: 'warn', text: 'Run /clear soon' }
      ]
    })
    if (advisor === null) {
      throw new Error('not a Jev value')
    }
    const card = advisorCardOf(REFEREE, advisor, [], MEMBER)
    expect(card.rows.map((one) => [one.text, one.gesture])).toEqual([
      ['★ main conversation · Opus 5.5·high', null],
      ['CI main (abc1234) paso en 22 min', 'ciPassed'],
      ['CI feat/x (def5678) 3/5', 'ciRunning'],
      ['! Run /clear soon', 'unsure']
    ])
  })

  it('draws every subagent Jev publishes, not only the newest few', () => {
    const agent = (id: string) => ({
      id,
      type: 'general-purpose',
      title: `Task ${id}`,
      branch: null,
      worktree: null,
      model: 'Haiku 4.5',
      effort: null,
      status: 'running',
      why: 'measuring',
      verdict: 'midiendo'
    })
    const card = advisorCardOf(REFEREE, jev(['a1', 'a2', 'a3', 'a4', 'a5'].map(agent)), [], MEMBER)
    expect(card.rows.map((one) => one.text)).toEqual([
      '★ main conversation · Opus 5.5·high',
      '↳ Task a1 · Haiku 4.5 · midiendo',
      '↳ Task a2 · Haiku 4.5 · midiendo',
      '↳ Task a3 · Haiku 4.5 · midiendo',
      '↳ Task a4 · Haiku 4.5 · midiendo',
      '↳ Task a5 · Haiku 4.5 · midiendo'
    ])
  })

  it('keeps a few rows at most, and says when there is none', () => {
    const many = Array.from({ length: 9 }, (_one, index) => entry(`a${index}`))
    expect(advisorCardOf(REFEREE, jev(), many, MEMBER).rows.map((one) => one.key)).toEqual([
      'main|Opus 5.5·high',
      'a5',
      'a6',
      'a7',
      'a8'
    ])
    const silent = advisorOf({ ...JEV_VALUE, model: null, modelId: null, effort: null })
    expect(silent === null ? null : advisorCardOf(REFEREE, silent, [], MEMBER).rows).toEqual([])
  })
})
