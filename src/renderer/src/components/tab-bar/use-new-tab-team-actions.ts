import { useMemo } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { launchAgentInNewTab } from '@/lib/launch-agent-in-new-tab'
import { openTeamSession } from '@/components/team-panel/team-session-open'
import { useTeamLeadPrompt } from '@/components/team-panel/use-team-lead-prompt'
import type { TeamTodoTicket } from '../../../../shared/team-panel-model-types'
import { addMemberPromptOf } from '../../../../shared/team-add-member-prompt'
import { reopenTeamLead, type TeamLeadReopen } from './new-tab-lead-reopen'
import { retireTeamLead, teamLeadRetireFailureOf } from '@/components/team-panel/team-lead-retire'
import type { NewTabTeamMenu } from './use-new-tab-team-menu'
import { teamLeadReopenFailureCopy } from './team-lead-reopen-failure-copy'

export type NewTabTeamActions = {
  onGoToLead: () => void
  onAddMember: (ticket: TeamTodoTicket, accountId: string | null) => void
  /** True once the host reopened the lead; a failure is toasted. */
  onReopen: () => Promise<boolean>
  onRetire: () => Promise<void>
  onStartFresh: (accountId: string | null) => void
}

const FRESH_LEAD_PROMPT = '/orca-game:lead fresh'

function reopenFailureOf(answer: TeamLeadReopen): string | null {
  switch (answer.kind) {
    case 'lead':
      return null
    case 'failed':
      return answer.failure
        ? teamLeadReopenFailureCopy(answer.failure)
        : translate('newTabMenu.team.reopenFailed', 'Could not reopen the team: {{value}}', {
            value: answer.reason
          })
    case 'nothing-kept':
      return translate('newTabMenu.team.reopenNothingKept', 'No kept lead to reopen')
    case 'unsupported':
      return translate('newTabMenu.team.reopenUnsupported', 'This host cannot reopen the team')
  }
}

// Why per worktree and outside the hook: the + menu closes on click, so a second click, or the
// lead notice beside it, would queue a second reopen that fails the same way and toasts again.
const reopening = new Set<string>()

/** What each Team row does; the lead and its kept conversation come from `menu` (ORCA-717). */
export function useNewTabTeamActions(args: {
  worktreeId: string
  groupId: string
  menu: NewTabTeamMenu
  onFocusTerminal: (tabId: string) => void
}): NewTabTeamActions {
  const { worktreeId, groupId, menu, onFocusTerminal } = args
  const live = menu.state.kind === 'lead-live' ? menu.state : null
  const sendToLead = useTeamLeadPrompt(live?.lead.terminalHandle ?? null)

  return useMemo(
    () => ({
      onGoToLead: () => {
        if (live) {
          const name = live.leadName ?? translate('newTabMenu.team.leadFallback', 'the lead')
          void openTeamSession(live.lead, name)
        }
      },
      onAddMember: (ticket, accountId) => {
        void sendToLead?.(
          `add-member:${ticket.identifier}`,
          addMemberPromptOf(ticket, accountId),
          ticket.identifier
        )
      },
      // Why the host and no pane here: /orca-game:lead in a new pane would reopen the lead beside it.
      onReopen: async () => {
        if (reopening.has(worktreeId)) {
          return false
        }
        reopening.add(worktreeId)
        const answer = await reopenTeamLead(menu.target, {
          worktreeId,
          project: menu.projectName ?? ''
        })
          .catch(
            (error: unknown): TeamLeadReopen => ({
              kind: 'failed',
              reason: error instanceof Error ? error.message : String(error)
            })
          )
          .finally(() => reopening.delete(worktreeId))
        const failure = reopenFailureOf(answer)
        if (failure) {
          toast.error(failure)
        }
        return failure === null
      },
      // Why by worktree: the kept lead has no pane, and its project is the one this menu shows.
      onRetire: async () => {
        const failure = teamLeadRetireFailureOf(await retireTeamLead(menu.target, { worktreeId }))
        if (failure) {
          toast.error(failure)
          return
        }
        toast.success(translate('newTabMenu.team.retired', 'Saved lead retired'))
      },
      onStartFresh: (accountId) => {
        const result = launchAgentInNewTab({
          agent: 'claude-agent-teams',
          worktreeId,
          groupId,
          prompt: FRESH_LEAD_PROMPT,
          ...(accountId ? { claudeAccountId: accountId } : {})
        })
        if (!result) {
          toast.error(
            translate(
              'auto.components.tab.bar.QuickLaunchButton.465e432ef1',
              'Could not build launch command for {{value0}}.',
              { value0: 'Claude Agent Teams' }
            )
          )
          return
        }
        if (result.tabId) {
          onFocusTerminal(result.tabId)
        }
      }
    }),
    [groupId, live, menu.projectName, menu.target, onFocusTerminal, sendToLead, worktreeId]
  )
}
