import React, { useMemo } from 'react'
import { DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import type { TuiAgent } from '../../../../shared/tui-agent'
import { agentRowAccountOf } from './new-tab-agent-row-account'
import { NewTabTeamMenuItems } from './NewTabTeamMenuItems'
import { QuickLaunchAgentMenuItems } from './QuickLaunchButton'
import { useNewTabAgentAccounts } from './use-new-tab-agent-accounts'
import { useNewTabTeamActions } from './use-new-tab-team-actions'
import { useNewTabTeamMenu } from './use-new-tab-team-menu'

type NewTabMenuSectionsProps = {
  worktreeId: string
  groupId: string
  onFocusTerminal: (tabId: string) => void
  /** The row of terminal, browser, markdown and emulator icons the tab bar builds. */
  children: React.ReactNode
}

const NO_HIDDEN: readonly TuiAgent[] = []
const TEAM_COVERED: readonly TuiAgent[] = ['claude-agent-teams']

/**
 * The + menu below its search, as upstream 1.4.304 lays it out: the icon row, the project's team,
 * then one plain agent list (ORCA-1701); mounts only while the menu is open (ORCA-717).
 */
export function NewTabMenuSections(props: NewTabMenuSectionsProps): React.JSX.Element {
  const { worktreeId, groupId, onFocusTerminal } = props
  const agentAccounts = useNewTabAgentAccounts(worktreeId)
  const menu = useNewTabTeamMenu(worktreeId)
  const actions = useNewTabTeamActions({ worktreeId, groupId, menu, onFocusTerminal })
  const { state } = menu
  const team = state.kind === 'lead-live' || state.kind === 'lead-closed' ? state : null
  // Why: a lead live, kept or restoring means the project has a team, so no second one.
  const hiddenAgents = state.kind === 'no-team' ? NO_HIDDEN : TEAM_COVERED
  const teamAccount = useMemo(
    () =>
      agentRowAccountOf({
        agent: team?.kind === 'lead-live' ? (team.memberAgent ?? 'claude') : 'claude-agent-teams',
        local: agentAccounts.local,
        providers: agentAccounts.providers,
        checked: 'member-default'
      }),
    [agentAccounts.local, agentAccounts.providers, team]
  )

  return (
    <>
      {props.children}
      <DropdownMenuSeparator />
      {team ? (
        <>
          <NewTabTeamMenuItems
            state={team}
            account={teamAccount}
            labelOf={agentAccounts.labelOf}
            {...actions}
            onReopen={() => void actions.onReopen()}
            onRetire={() => void actions.onRetire()}
          />
          <DropdownMenuSeparator />
        </>
      ) : null}
      <QuickLaunchAgentMenuItems
        worktreeId={worktreeId}
        groupId={groupId}
        onFocusTerminal={onFocusTerminal}
        agentAccounts={agentAccounts}
        hiddenAgents={hiddenAgents}
      />
    </>
  )
}
