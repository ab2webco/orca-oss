import { translate } from '@/i18n/i18n'
import type { OnboardingStepId, OnboardingWorkMode } from './onboarding-steps'

/** Each step's question and one line under it. */
export function onboardingStepCopy(
  step: OnboardingStepId,
  mode: OnboardingWorkMode | null
): { title: string; text: string } {
  if (step === 'project' && mode === 'agent') {
    return {
      title: translate(
        'onboarding.step.projectAgent.title',
        'Which project will the agent work on?'
      ),
      text: translate(
        'onboarding.step.projectAgent.text',
        'The agent opens in this project’s workspace.'
      )
    }
  }
  switch (step) {
    case 'mode':
      return {
        title: translate('onboarding.step.mode.title', 'How do you want to work?'),
        text: translate(
          'onboarding.step.mode.text',
          'You can open more agents or start a team at any time.'
        )
      }
    case 'project':
      return {
        title: translate('onboarding.step.project.title', 'Which project will the team work on?'),
        text: translate(
          'onboarding.step.project.text',
          'Members work in their own workspace of this project, one per task.'
        )
      }
    case 'account':
      return {
        title: translate('onboarding.step.account.title', 'Which account runs the lead?'),
        text: translate(
          'onboarding.step.account.text',
          'The lead talks with you and launches members. Pick the account with the most room.'
        )
      }
    case 'tracker':
      return {
        title: translate('onboarding.step.tracker.title', 'Where does the work come from?'),
        text: translate(
          'onboarding.step.tracker.text',
          'With a tracker the lead takes tickets from its board. It is optional.'
        )
      }
    case 'lead':
      return {
        title: translate('onboarding.step.lead.title', 'Start your lead'),
        text: translate(
          'onboarding.step.lead.text',
          'It opens in the Team panel and waits for what you want done.'
        )
      }
  }
}
