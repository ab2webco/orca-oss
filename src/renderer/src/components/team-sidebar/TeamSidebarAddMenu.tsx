import React, { useMemo, useState } from 'react'
import { FolderPlus, ListTodo, Plus } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { NewTabTeamMenuItems } from '@/components/tab-bar/NewTabTeamMenuItems'
import { agentRowAccountOf } from '@/components/tab-bar/new-tab-agent-row-account'
import { useNewTabAgentAccounts } from '@/components/tab-bar/use-new-tab-agent-accounts'
import { useNewTabTeamActions } from '@/components/tab-bar/use-new-tab-team-actions'
import { useNewTabTeamMenu } from '@/components/tab-bar/use-new-tab-team-menu'
import { openWorkspaceCreationComposerWithTourHandoff } from '@/components/contextual-tours/workspace-creation-tour-handoff'
import { useStartTeam } from '@/components/team-panel/use-start-team'
import { useTeamSidebarStore } from './team-sidebar-store'
import { TeamStartLeadMenuItem } from './team-start-lead'
import { teamProjectLeadBlocksStart, type TeamProjectLead } from './team-project-lead'
import { TeamProjectLeadItems } from './team-project-lead-items'
import { refreshTeamSidebarLeads } from './use-team-sidebar-leads'

const ROW = 'gap-2 rounded-[7px] px-2 py-1.5 text-[12px] leading-5 font-medium'
const ICON = 'size-4 shrink-0 text-muted-foreground'

// Why: launchAgentInNewTab already activates the new tab; the tab bar's focus queue is its own.
const NO_FOCUS = (): void => undefined

/** The tab bar's Team group (go to lead, add member, reopen), for the lead's worktree. */
function TeamGroup({ worktreeId, groupId }: { worktreeId: string; groupId: string }) {
  const agentAccounts = useNewTabAgentAccounts(worktreeId)
  const menu = useNewTabTeamMenu(worktreeId)
  const actions = useNewTabTeamActions({ worktreeId, groupId, menu, onFocusTerminal: NO_FOCUS })
  const team =
    menu.state.kind === 'lead-live' || menu.state.kind === 'lead-closed' ? menu.state : null
  const account = useMemo(
    () =>
      agentRowAccountOf({
        agent: team?.kind === 'lead-live' ? (team.memberAgent ?? 'claude') : 'claude-agent-teams',
        local: agentAccounts.local,
        providers: agentAccounts.providers,
        checked: 'member-default'
      }),
    [agentAccounts.local, agentAccounts.providers, team]
  )
  if (!team) {
    return null
  }
  return (
    <>
      <NewTabTeamMenuItems
        state={team}
        account={account}
        labelOf={agentAccounts.labelOf}
        {...actions}
        onReopen={() => void actions.onReopen()}
        onRetire={() => void actions.onRetire()}
      />
      <DropdownMenuSeparator />
    </>
  )
}

/** The + beside the Team header; what it offers follows the selection (ORCA-1652). */
export function TeamSidebarAddMenu({
  leadWorktreeId,
  projectLead
}: {
  leadWorktreeId: string | null
  /** The open project's lead on any host; with one, Start becomes Go to the lead (ORCA-1783). */
  projectLead: TeamProjectLead
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const selection = useTeamSidebarStore((s) => s.selection)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const openModal = useAppStore((s) => s.openModal)
  const canCreateWorkspace = useAppStore((s) => s.repos.length > 0)
  const groupId = useAppStore((s) =>
    leadWorktreeId ? (s.activeGroupIdByWorktree[leadWorktreeId] ?? null) : null
  )
  const project = selection?.kind === 'project' ? selection : null
  const startTeam = useStartTeam()
  const label = translate('teamSidebar.add.label', 'New')

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        // Why read on open: the 30 s poll may still list a lead that stopped, or miss a new one.
        if (next) {
          refreshTeamSidebarLeads()
        }
        setOpen(next)
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={label}
              data-team-sidebar-add=""
              className="text-muted-foreground"
            >
              <Plus className="size-3.5" strokeWidth={2.25} />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-64 p-1">
        {/* Why mount on open: the Team group reads the host's leads once per menu open, as the tab bar's. */}
        {open && !project && leadWorktreeId && groupId ? (
          <TeamGroup worktreeId={leadWorktreeId} groupId={groupId} />
        ) : null}
        {!project && !leadWorktreeId && !teamProjectLeadBlocksStart(projectLead) ? (
          <TeamStartLeadMenuItem
            className={ROW}
            iconClassName={ICON}
            onStart={startTeam ? (accountId) => startTeam('lead', accountId) : null}
          />
        ) : null}
        {/* Why after Start on no answer: an unanswering host is unknown, so it adds a note, not a block. */}
        {!project && !leadWorktreeId && projectLead.kind !== 'none' ? (
          <TeamProjectLeadItems projectLead={projectLead} className={ROW} iconClassName={ICON} />
        ) : null}
        {project ? null : (
          <DropdownMenuItem className={ROW} onSelect={() => openTaskPage()}>
            <ListTodo className={ICON} />
            {translate('teamSidebar.add.fromTicket', 'Start from a ticket')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className={ROW}
          disabled={!canCreateWorkspace}
          onSelect={() =>
            project
              ? openModal('new-workspace-composer', {
                  telemetrySource: 'sidebar',
                  initialRepoId: project.repoId
                })
              : openWorkspaceCreationComposerWithTourHandoff()
          }
        >
          <Plus className={ICON} />
          {translate('auto.components.sidebar.SidebarHeader.92154beb7e', 'New workspace')}
        </DropdownMenuItem>
        <DropdownMenuItem className={ROW} onSelect={() => openModal('add-repo')}>
          <FolderPlus className={ICON} />
          {translate('auto.components.sidebar.SidebarHeader.25a95899c9', 'Add Project')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
