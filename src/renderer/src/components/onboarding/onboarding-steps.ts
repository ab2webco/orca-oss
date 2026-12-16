import type { OnboardingCheck } from './onboarding-checks'

export type OnboardingStepId = 'mode' | 'project' | 'account' | 'tracker' | 'lead'

/** One agent in the project, or a team: a lead that hands each task to a member (ORCA-1783). */
export type OnboardingWorkMode = 'agent' | 'team'

const TEAM_STEPS: readonly OnboardingStepId[] = ['mode', 'project', 'account', 'tracker', 'lead']
const AGENT_STEPS: readonly OnboardingStepId[] = ['mode', 'project']

/** The steps a choice asks for; before the choice, the longer team run, so the count never grows. */
export function onboardingStepsOf(mode: OnboardingWorkMode | null): readonly OnboardingStepId[] {
  return mode === 'agent' ? AGENT_STEPS : TEAM_STEPS
}

/** Whether Next opens: a red required step blocks it, and All set waits for a running lead. */
export function onboardingStepCanAdvance(step: OnboardingStepId, check: OnboardingCheck): boolean {
  switch (step) {
    case 'mode':
    case 'project':
    case 'lead':
      return check.kind === 'ok'
    case 'account':
      // Why unknown passes: a paired host's login is unreadable here; starting its lead proves it.
      return check.kind === 'ok' || check.kind === 'unknown'
    case 'tracker':
      return true
  }
}
