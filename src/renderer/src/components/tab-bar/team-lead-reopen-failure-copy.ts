import { translate } from '@/i18n/i18n'
import type { GameLeadResumeFailure } from '../../../../shared/game-lead-resume-failure'

/** Why a reopen failed and what to do next, in the person's language (ORCA-1686). */
export function teamLeadReopenFailureCopy(failure: GameLeadResumeFailure): string {
  const on = failure.account
    ? translate('newTabMenu.team.reopenOnAccount', ' on account {{account}}', {
        account: failure.account
      })
    : ''
  switch (failure.kind) {
    case 'missing':
      return translate(
        'newTabMenu.team.reopenMissing',
        "Could not reopen the team: Orca found its lead's conversation in no Claude account. Start a fresh lead from the + menu."
      )
    case 'not-started':
      return translate(
        'newTabMenu.team.reopenNotStarted',
        'Could not reopen the team: Claude did not start{{on}} before Orca stopped waiting. Try Reopen team again; if it still does not start, start a fresh lead from the + menu.',
        { on }
      )
    case 'exited':
      // Why Claude's words stay as printed: they are its own message, quoted.
      return failure.said
        ? translate(
            'newTabMenu.team.reopenExitedSaid',
            'Could not reopen the team: Claude closed{{on}} instead of reopening the conversation. Claude said: “{{said}}”. Try Reopen team again, or start a fresh lead from the + menu.',
            { on, said: failure.said }
          )
        : translate(
            'newTabMenu.team.reopenExitedSilent',
            'Could not reopen the team: Claude closed{{on}} right after it started, without saying why. Open a new Claude tab on the same account to see what it asks for, then try Reopen team again.',
            { on }
          )
  }
}
