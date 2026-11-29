import { describe, expect, it } from 'vitest'
import {
  GAME_OWNER_QUESTIONS_MAX,
  addGameOwnerQuestion,
  parseGameOwnerQuestion,
  type GameOwnerQuestion
} from './orchestrator-game-owner-questions'
import {
  closeGameOwnerQuestionsOfFreed,
  listedGameOwnerQuestions,
  withdrawGameOwnerQuestion
} from './orchestrator-game-owner-question-withdrawal'

const ASKED_AT = '2026-11-28T10:00:00.000Z'
const asked = (id: string, tickets: string[] = ['ORCA-1']): GameOwnerQuestion => ({
  id,
  ticket: tickets[0] ?? null,
  ...(tickets.length > 1 ? { tickets } : {}),
  question: `Question ${id}?`,
  options: [],
  context: null,
  askedAt: ASKED_AT,
  answer: null
})
const BY_LEAD = { at: '2026-11-28T11:00:00.000Z', by: 'lead' as const, reason: null }

describe('owner question withdrawal (ORCA-1486)', () => {
  it('keeps a withdrawal through a parse, and drops one that is unreadable or on an answer', () => {
    expect(parseGameOwnerQuestion({ ...asked('oq_1'), withdrawn: BY_LEAD })?.withdrawn).toEqual(
      BY_LEAD
    )
    expect(parseGameOwnerQuestion({ ...asked('oq_1'), withdrawn: { at: 1 } })).not.toHaveProperty(
      'withdrawn'
    )
    const answered = { ...asked('oq_1'), answer: { text: 'Yes', at: ASKED_AT } }
    expect(parseGameOwnerQuestion({ ...answered, withdrawn: BY_LEAD })).not.toHaveProperty(
      'withdrawn'
    )
  })

  it('withdraws an open question once, and never an answered one', () => {
    const answered = { ...asked('oq_2'), answer: { text: 'Yes', at: ASKED_AT } }
    const first = withdrawGameOwnerQuestion([asked('oq_1'), answered], 'oq_1', BY_LEAD)
    if (first.kind !== 'withdrawn') {
      throw new Error(first.kind)
    }
    expect(first.list[1]).toBe(answered)
    expect(withdrawGameOwnerQuestion(first.list, 'oq_1', BY_LEAD).kind).toBe('repeated')
    expect(withdrawGameOwnerQuestion(first.list, 'oq_2', BY_LEAD).kind).toBe('answered')
    expect(withdrawGameOwnerQuestion(first.list, 'oq_3', BY_LEAD).kind).toBe('not_found')
  })

  it('lets a withdrawn question be dropped for room, as an answered one is', () => {
    const full: GameOwnerQuestion[] = [{ ...asked('oq_old'), withdrawn: BY_LEAD }]
    for (let index = 1; index < GAME_OWNER_QUESTIONS_MAX; index += 1) {
      full.push(asked(`oq_${index}`))
    }
    const next = addGameOwnerQuestion(full, asked('oq_new'))
    expect(next).toHaveLength(GAME_OWNER_QUESTIONS_MAX)
    expect(next.map((one) => (one as GameOwnerQuestion).id)).not.toContain('oq_old')
  })

  it('closes a question once the member of every ticket it names is freed after it was asked', () => {
    const list = [asked('oq_one'), asked('oq_both', ['ORCA-1', 'ORCA-2']), asked('oq_none', [])]
    const before = { ticket: 'ORCA-1', endedAt: '2026-11-28T09:00:00.000Z' }
    const after = (ticket: string) => ({ ticket, endedAt: '2026-11-28T12:00:00.000Z' })
    const at = '2026-11-28T12:00:01.000Z'

    expect(closeGameOwnerQuestionsOfFreed(list, [before], at)).toEqual({ list: null, closed: [] })
    const one = closeGameOwnerQuestionsOfFreed(list, [before, after('orca-1')], at)
    expect(one.closed.map((q) => q.id)).toEqual(['oq_one'])
    expect(one.closed[0]?.withdrawn).toEqual({ at, by: 'freed', reason: null })
    const both = closeGameOwnerQuestionsOfFreed(list, [after('ORCA-1'), after('ORCA-2')], at)
    expect(both.closed.map((q) => q.id)).toEqual(['oq_one', 'oq_both'])
    expect(both.list?.[2]).toBe(list[2])
  })

  it('lists withdrawn questions only with both all and withdrawn', () => {
    const list = [asked('oq_open'), { ...asked('oq_gone'), withdrawn: BY_LEAD }, 'junk']
    const ids = (args: { all?: boolean; withdrawn?: boolean }) =>
      listedGameOwnerQuestions(list, args).map((one) => one.id)
    expect(ids({})).toEqual(['oq_open'])
    expect(ids({ all: true })).toEqual(['oq_open'])
    expect(ids({ all: true, withdrawn: true })).toEqual(['oq_open', 'oq_gone'])
  })
})
