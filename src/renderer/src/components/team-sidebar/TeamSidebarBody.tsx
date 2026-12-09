import React, { useMemo } from 'react'
import { Loader2 } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useLocalHostName } from '@/lib/use-local-host-name'
import type { GameInboxScope } from '@/components/game-inbox/game-owner-questions-client'
import { useGameOwnerQuestions } from '@/components/game-inbox/useGameOwnerQuestions'
import { useTeamPanelModel, useTeamPanelTarget } from '@/components/team-panel/use-team-panel-model'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import {
  TeamPanelQueueSection,
  teamQueueEntriesOf
} from '@/components/team-panel/team-panel-queue-section'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import {
  teamSidebarHostGroups,
  teamSidebarOpenQuestions,
  teamSidebarProjects
} from './team-sidebar-model'
import { useTeamSidebarStore } from './team-sidebar-store'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { TeamSidebarAddMenu } from './TeamSidebarAddMenu'
import {
  TeamSidebarAgents,
  TeamSidebarNeedsYou,
  TeamSidebarProjects
} from './team-sidebar-sections'

function TeamView({ team }: { team: TeamPanelGameModel }): React.JSX.Element {
  const look = useTeamPanelLook({ background: true })
  const now = useNow(30_000)
  const localHostName = useLocalHostName()
  // Why the panel's target: selecting a remote member moves the active host, not the lead's board.
  const target = useTeamPanelTarget()
  const selection = useTeamSidebarStore((s) => s.selection)
  const leadWorktreeId = team.lead.worktreeId
  // Why the lead's worktree: the board is the lead's, and selecting a member moves the active worktree.
  const scope = useMemo<GameInboxScope | null>(
    () => (leadWorktreeId && target ? { target, worktreeId: leadWorktreeId } : null),
    [leadWorktreeId, target]
  )
  const read = useGameOwnerQuestions(scope)
  const questions = useMemo(() => teamSidebarOpenQuestions(read.questions), [read.questions])
  const groups = useMemo(
    () => teamSidebarHostGroups(team.members, localHostName),
    [team.members, localHostName]
  )
  const selectedPaneKey = selection && selection.kind !== 'project' ? selection.paneKey : null
  return (
    <>
      <TeamSidebarNeedsYou questions={questions} onAnswer={read.answer} />
      <TeamSidebarAgents
        lead={team.lead}
        groups={groups}
        look={look}
        now={now}
        selectedPaneKey={selectedPaneKey}
        onSelectLead={() =>
          selectTeamSidebarRow({
            kind: 'lead',
            paneKey: team.lead.paneKey,
            worktreeId: leadWorktreeId
          })
        }
        onSelectMember={(paneKey, worktreeId) =>
          selectTeamSidebarRow({ kind: 'member', paneKey, worktreeId })
        }
      />
      <div data-team-sidebar-section="queue" className="mt-2 empty:hidden">
        <TeamPanelQueueSection entries={teamQueueEntriesOf(team)} />
      </div>
    </>
  )
}

function Notice({
  title,
  text,
  action
}: {
  title: string
  text?: string
  action?: { label: string; run: () => void }
}): React.JSX.Element {
  return (
    <div
      data-team-sidebar-notice=""
      className="flex flex-col gap-1 px-3 py-4 text-xs text-muted-foreground"
    >
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {text ? <p className="break-words">{text}</p> : null}
      {action ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1.5 self-start text-xs"
          onClick={action.run}
        >
          {action.label}
        </Button>
      ) : null}
    </div>
  )
}

/** The Team-first left sidebar body: needs you, the lead and its members by host, the queue, projects. */
export function TeamSidebarBody(): React.JSX.Element {
  const source = useTeamPanelModel({ background: true })
  const repos = useAppStore((s) => s.repos)
  const worktreesByRepo = useAppStore((s) => s.worktreesByRepo)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const selection = useTeamSidebarStore((s) => s.selection)
  const projects = useMemo(
    () => teamSidebarProjects(repos, worktreesByRepo),
    [repos, worktreesByRepo]
  )
  const { section } = source
  const team = section.kind === 'ready' && section.value.kind === 'team' ? section.value : null

  let body: React.JSX.Element
  if (team) {
    body = <TeamView team={team} />
  } else if (section.kind === 'loading') {
    body = (
      <div
        data-team-sidebar-loading=""
        className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground"
      >
        <Loader2 className="size-3.5 animate-spin" />
        {translate('teamSidebar.loading', 'Reading the team…')}
      </div>
    )
  } else if (section.kind === 'error') {
    body = (
      <Notice
        title={translate('teamSidebar.error.title', 'The team could not be read')}
        text={section.message}
        action={
          source.retry
            ? { label: translate('teamSidebar.error.retry', 'Retry'), run: source.retry }
            : undefined
        }
      />
    )
  } else {
    body = (
      <Notice
        title={translate('teamSidebar.empty.title', 'No lead in this project')}
        text={translate(
          'teamSidebar.empty.text',
          'Start a lead from the + menu, or pick a ticket for it.'
        )}
        action={{
          label: translate('teamSidebar.add.fromTicket', 'Start from a ticket'),
          run: () => openTaskPage()
        }}
      />
    )
  }

  return (
    <div data-team-sidebar="" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-worktree-sidebar-border pl-3 pr-2">
        <span className="text-[13px] font-semibold text-foreground">
          {translate('teamSidebar.rail.team', 'Team')}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {team?.projectName ?? ''}
        </span>
        <TeamSidebarAddMenu leadWorktreeId={team?.lead.worktreeId ?? null} />
      </div>
      <div className="worktree-sidebar-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
        {body}
        <TeamSidebarProjects
          projects={projects}
          selectedRepoId={selection?.kind === 'project' ? selection.repoId : null}
          onSelect={(project) =>
            selectTeamSidebarRow({
              kind: 'project',
              repoId: project.repoId,
              worktreeId: project.latestWorktreeId
            })
          }
        />
      </div>
    </div>
  )
}
