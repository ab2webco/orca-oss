import { describe, expect, it } from 'vitest'

import { advisorDecisionsOf } from '../hooks/advisor-decisions'
import { advisorOf, type Advisor } from '../hooks/allies'

const agent = (id: string, why: string, model: string | null, verdict: string) => ({
  id,
  type: 'general-purpose',
  title: `Task ${id}`,
  branch: null,
  worktree: null,
  model,
  effort: model === null ? null : 'medium',
  status: 'running',
  why,
  verdict
})

const jev = (patch: Record<string, unknown> = {}): Advisor => {
  const advisor = advisorOf({
    version: 1,
    locale: 'es',
    line: 'jev · 1 agente',
    model: 'Opus 5.5',
    modelId: 'claude-opus-5-5',
    effort: 'high',
    subagents: [agent('a1', 'inherited', null, 'igual')],
    ci: [],
    notices: [],
    ...patch
  })
  if (advisor === null) {
    throw new Error('not a Jev value')
  }
  return advisor
}

const after = (patch: Record<string, unknown>) => {
  const first = advisorDecisionsOf(null, jev())
  return advisorDecisionsOf(first.seen, jev(patch))
}

const keys = (next: ReturnType<typeof after>) => next.decisions.map((one) => one.key)

describe('advisorDecisionsOf', () => {
  it('logs the first value it sees as where things stand, and nothing again for the same value', () => {
    const first = advisorDecisionsOf(null, jev())
    expect(first.decisions.map((one) => one.key)).toEqual(['a1|inherited|null|null'])
    expect(advisorDecisionsOf(first.seen, jev()).decisions).toEqual([])
  })

  it('logs a lowered model with Jev’s own model and verdict', () => {
    const next = after({
      subagents: [
        agent('a1', 'inherited', null, 'igual'),
        agent('a2', 'lowered', 'Sonnet 5', 'Sonnet basta')
      ]
    })
    expect(next.decisions).toEqual([
      expect.objectContaining({
        title: 'Task a2',
        model: 'Sonnet 5',
        effort: 'medium',
        verdict: 'Sonnet basta',
        gesture: 'lowered'
      })
    ])
  })

  it.each([
    ['raised', 'raised'],
    ['chosen', 'approved'],
    ['same', 'approved'],
    ['explicit', 'approved'],
    ['inherited', 'approved'],
    ['kept-unsure', 'unsure'],
    ['measuring', 'unsure']
  ])('marks %s as %s', (why, gesture) => {
    const next = after({ subagents: [agent('a9', why, 'Opus 5.5', 'v')] })
    expect(next.decisions.map((one) => one.gesture)).toEqual([gesture])
  })

  it('logs a decision it has no gesture for', () => {
    const next = after({ subagents: [agent('a9', 'teammate', null, 'compañero')] })
    expect(next.decisions.map((one) => one.gesture)).toEqual([null])
  })

  it('reads the same agent with a new verdict as a new decision', () => {
    const next = after({ subagents: [agent('a1', 'measuring', null, 'midiendo')] })
    expect(keys(next)).toEqual(['a1|measuring|null|null'])
  })

  // Why: a drawing can read a value older than the one already logged; it must not log it twice.
  it('never logs a decision again once it has seen it', () => {
    const first = advisorDecisionsOf(null, jev())
    const lowered = jev({ subagents: [agent('a2', 'lowered', 'Sonnet 5', 'baja')] })
    const once = advisorDecisionsOf(first.seen, lowered)
    expect(keys(once)).toEqual(['a2|lowered|Sonnet 5|medium'])
    const back = advisorDecisionsOf(once.seen, jev())
    expect(advisorDecisionsOf(back.seen, lowered).decisions).toEqual([])
  })

  // Why: a subagent that got the model is the decision; a main row for the same model is the wrong attribution.
  it('attributes a model change that came with a new subagent to that subagent, not the main conversation', () => {
    const next = after({
      model: 'Sonnet 5',
      effort: 'medium',
      subagents: [
        agent('a1', 'inherited', null, 'igual'),
        agent('a2', 'lowered', 'Sonnet 5', 'baja')
      ]
    })
    expect(next.decisions.map((one) => one.title)).toEqual(['Task a2'])
  })

  it('carries each subagent id on its decision, and none on the main conversation', () => {
    const next = after({
      model: 'Sonnet 5',
      effort: 'medium',
      subagents: [agent('a2', 'lowered', 'Haiku 5', 'baja')]
    })
    expect(next.decisions.map((one) => one.id)).toEqual([null, 'a2'])
  })

  it('logs the main conversation changing model or effort', () => {
    const next = after({ model: 'Sonnet 5', effort: 'medium' })
    expect(next.decisions).toEqual([
      expect.objectContaining({ title: null, model: 'Sonnet 5', effort: 'medium' })
    ])
  })
})
