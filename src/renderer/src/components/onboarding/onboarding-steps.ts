import type { OnboardingCheck } from './onboarding-checks'

export type OnboardingStepId = 'project' | 'account' | 'tracker' | 'lead'

export const ONBOARDING_STEPS: readonly OnboardingStepId[] = [
  'project',
  'account',
  'tracker',
  'lead'
]

/** Whether Next opens: a red required step blocks it, and All set waits for a running lead. */
export function onboardingStepCanAdvance(step: OnboardingStepId, check: OnboardingCheck): boolean {
  switch (step) {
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
