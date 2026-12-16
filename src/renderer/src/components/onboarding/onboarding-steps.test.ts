import { describe, expect, it } from 'vitest'
import type { OnboardingCheck } from './onboarding-checks'
import { onboardingStepCanAdvance, onboardingStepsOf } from './onboarding-steps'

const ok: OnboardingCheck = { kind: 'ok', detail: null }
const red: OnboardingCheck = { kind: 'fail', reason: 'no-project' }
const unknown: OnboardingCheck = { kind: 'unknown' }
const checking: OnboardingCheck = { kind: 'checking' }
const todo: OnboardingCheck = { kind: 'todo' }

describe('onboardingStepCanAdvance', () => {
  it('blocks Next on a red or still-checking project', () => {
    expect(onboardingStepCanAdvance('project', ok)).toBe(true)
    expect(onboardingStepCanAdvance('project', red)).toBe(false)
    expect(onboardingStepCanAdvance('project', checking)).toBe(false)
  })

  it('lets an account Orca cannot read pass, since a remote host proves it by starting the lead', () => {
    expect(onboardingStepCanAdvance('account', unknown)).toBe(true)
    expect(onboardingStepCanAdvance('account', red)).toBe(false)
  })

  it('never blocks on the tracker, which is optional', () => {
    expect(onboardingStepCanAdvance('tracker', red)).toBe(true)
    expect(onboardingStepCanAdvance('tracker', unknown)).toBe(true)
  })

  it('opens All set only once the lead runs', () => {
    expect(onboardingStepCanAdvance('lead', todo)).toBe(false)
    expect(onboardingStepCanAdvance('lead', checking)).toBe(false)
    expect(onboardingStepCanAdvance('lead', ok)).toBe(true)
  })

  it('holds the first step until one agent or a team is picked and ready', () => {
    expect(onboardingStepCanAdvance('mode', todo)).toBe(false)
    expect(onboardingStepCanAdvance('mode', checking)).toBe(false)
    expect(onboardingStepCanAdvance('mode', ok)).toBe(true)
  })
})

describe('onboardingStepsOf (ORCA-1783)', () => {
  it('asks one agent only for its project, and a team for its account, tracker and lead too', () => {
    expect(onboardingStepsOf('agent')).toEqual(['mode', 'project'])
    expect(onboardingStepsOf('team')).toEqual(['mode', 'project', 'account', 'tracker', 'lead'])
  })

  it('counts the team run before the choice, so the count never grows after it', () => {
    expect(onboardingStepsOf(null)).toEqual(onboardingStepsOf('team'))
  })
})
