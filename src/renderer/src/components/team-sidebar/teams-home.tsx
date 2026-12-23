import React, { useMemo } from 'react'
import { Network, RotateCw, X } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { useGameInboxAppState } from '@/components/game-inbox/game-inbox-app-state'
import { answerGameOwnerQuestion } from '@/components/game-inbox/game-owner-questions-client'
import { signalGameOwnerQuestionsChanged } from '@/components/game-inbox/game-owner-questions-signal'
import { GameOwnerQuestionCard } from '@/components/game-inbox/GameOwnerQuestionCard'
import type { GameOwnerReply } from '../../../../shared/orchestrator-game-owner-questions'
import { TeamSidebarSectionLabel } from './team-sidebar-sections'
import { TeamSkeletonRows } from './team-sidebar-skeleton'
import { useTeamSidebarHostLabel } from './team-sidebar-host-label'
import {
  refreshTeamSidebarLeads,
  useTeamLeadReads,
  useTeamSidebarLeads
} from './use-team-sidebar-leads'
import {
  teamsHomeCounts,
  teamsHomeQuestionGroups,
  teamsHomeQuestionsByProject,
  teamsHomeTeams,
  teamsHomeUnreadQuestionHosts,
  teamsHomeWithOpenTeam,
  type TeamsHomeQuestionGroup
} from './teams-home-model'
import { TeamsHomeTeam } from './teams-home-team'
import { closeTeamsOverview } from './teams-home-open'

function teamsText(count: number): string {
  return count === 1
    ? translate('teamsHome.counts.teamOne', '1 team')
    : translate('teamsHome.counts.teams', '{{count}} teams', { count })
}

function membersText(count: number): string {
  return count === 1
    ? translate('teamsHome.counts.memberOne', '1 member')
    : translate('teamsHome.counts.members', '{{count}} members', { count })
}

function hostsText(count: number): string {
  return count === 1
    ? translate('teamsHome.counts.hostOne', 'on 1 host')
    : translate('teamsHome.counts.hosts', 'on {{count}} hosts', { count })
}

function checkAgain(): void {
  refreshTeamSidebarLeads()
  signalGameOwnerQuestionsChanged()
}

async function answerIn(
  group: TeamsHomeQuestionGroup,
  id: string,
  reply: GameOwnerReply
): Promise<void> {
  if (!group.worktreeId) {
    throw new Error(
      translate(
        'auto.components.game-inbox.SidebarGameInboxEntry.noWorktree',
        'Open this project in Orca to answer.'
      )
    )
  }
  const target = group.environmentId
    ? ({ kind: 'environment', environmentId: group.environmentId } as const)
    : ({ kind: 'local' } as const)
  await answerGameOwnerQuestion({ target, worktreeId: group.worktreeId }, id, reply)
  signalGameOwnerQuestionsChanged()
}

/** Every project's open questions, on every host, answered here without opening the project. */
function TeamsHomeNeedsYou({
  groups,
  partial
}: {
  groups: readonly TeamsHomeQuestionGroup[]
  /** A host did not answer, so an empty list may still hide a question. */
  partial: boolean
}) {
  const environments = useAppStore((s) => s.runtimeEnvironments)
  const localHostName = useLocalHostName()
  const total = groups.reduce((sum, group) => sum + group.questions.length, 0)
  return (
    <section
      data-teams-home-needs-you={total}
      aria-label={translate('teamsHome.needsYou', 'Needs you')}
    >
      <TeamSidebarSectionLabel
        title={translate('teamsHome.needsYou', 'Needs you')}
        count={total > 0 ? total : undefined}
      />
      {groups.length === 0 ? (
        <p data-teams-home-needs-you-empty="" className="px-3 text-xs text-muted-foreground">
          {partial
            ? translate(
                'teamsHome.needsYouEmptyPartial',
                'No team on the hosts that answered is waiting on you.'
              )
            : translate('teamsHome.needsYouEmpty', 'No team is waiting on you.')}
        </p>
      ) : (
        <div className="flex flex-col gap-3 px-3">
          {groups.map((group, index) => {
            const host = group.environmentId
              ? (environments.find((one) => one.id === group.environmentId)?.name ??
                group.environmentId)
              : localHostName
            return (
              <div
                key={group.key}
                data-teams-home-asks={group.project}
                className="flex flex-col gap-1.5"
              >
                <p className="truncate text-xs text-muted-foreground">
                  {translate('teamsHome.askedBy', '{{project}} on {{host}}', {
                    project: group.project,
                    host
                  })}
                </p>
                {group.questions.map((question, at) => (
                  <GameOwnerQuestionCard
                    key={question.id}
                    question={question}
                    needsYou={index === 0 && at === 0}
                    placeholder={translate('teamsHome.answerPlaceholder', 'Answer the lead')}
                    onAnswer={(reply) => answerIn(group, question.id, reply)}
                  />
                ))}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/**
 * All teams (ORCA-1783): every project's team on every host, what waits on the person across all of
 * them, and a line to each lead. It reads each host's registry and runs no agent of its own.
 */
export function TeamsHome(): React.JSX.Element {
  const now = useNow(30_000)
  const { section } = useTeamPanelModel({ background: true })
  const openMembers =
    section.kind === 'ready' && section.value.kind === 'team' ? section.value.members : null
  const leadRows = useTeamSidebarLeads()
  const rows = useMemo(() => teamsHomeWithOpenTeam(leadRows, openMembers), [leadRows, openMembers])
  const reads = useTeamLeadReads()
  const hostLabelOf = useTeamSidebarHostLabel()
  const questionHosts = useGameInboxAppState((s) => s.hosts)
  const groups = useMemo(() => teamsHomeQuestionGroups(questionHosts), [questionHosts])
  const asksByProject = useMemo(() => teamsHomeQuestionsByProject(groups), [groups])
  const teams = useMemo(() => teamsHomeTeams(rows, asksByProject), [rows, asksByProject])
  const counts = teamsHomeCounts(rows)
  const environments = useAppStore((s) => s.runtimeEnvironments)
  const localHostName = useLocalHostName()
  const unread = useMemo(() => {
    const labels = reads
      .filter((one) => one.state === 'failed')
      .map((one) => hostLabelOf(one.hostId))
    for (const environmentId of teamsHomeUnreadQuestionHosts(questionHosts)) {
      labels.push(
        environmentId
          ? (environments.find((one) => one.id === environmentId)?.name ?? environmentId)
          : localHostName
      )
    }
    return [...new Set(labels)]
  }, [reads, hostLabelOf, questionHosts, environments, localHostName])
  const reading = rows.length === 0 && reads.some((one) => one.state === 'pending')
  return (
    <div data-teams-home="" className="flex flex-col pb-3">
      <header className="flex items-start gap-2.5 px-3 pb-1 pt-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-muted text-foreground">
          <Network className="size-5" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
          <h2 className="truncate text-[13px] font-semibold text-foreground">
            {translate('teamsHome.title', 'All teams')}
          </h2>
          <p
            data-teams-home-counts=""
            className="flex flex-wrap gap-x-2.5 text-[11px] tabular-nums text-muted-foreground"
          >
            <span>{teamsText(counts.teams)}</span>
            {counts.members > 0 ? <span>{membersText(counts.members)}</span> : null}
            {counts.working > 0 ? (
              <span>
                {translate('teamsHome.counts.working', '{{count}} working', {
                  count: counts.working
                })}
              </span>
            ) : null}
            {counts.teams > 0 ? <span>{hostsText(counts.hosts)}</span> : null}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          data-teams-home-close=""
          aria-label={translate('teamsHome.close', 'Close All teams')}
          onClick={closeTeamsOverview}
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </header>
      {unread.length > 0 ? (
        <div
          data-teams-home-unread=""
          role="status"
          className="mx-3 mt-2 flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground"
        >
          <span className="min-w-0 flex-1">
            {translate(
              'teamsHome.unread',
              '{{hosts}} did not answer, so its teams and questions are missing here.',
              { hosts: unread.join(', ') }
            )}
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={checkAgain}>
            <RotateCw aria-hidden="true" />
            {translate('teamSidebar.projectLead.checkAgainShort', 'Check again')}
          </Button>
        </div>
      ) : null}
      <TeamsHomeNeedsYou groups={groups} partial={unread.length > 0} />
      <section aria-label={translate('teamsHome.teams', 'Teams')}>
        <TeamSidebarSectionLabel
          title={translate('teamsHome.teams', 'Teams')}
          count={rows.length > 0 ? rows.length : undefined}
        />
        {reading ? (
          <TeamSkeletonRows
            label={translate('teamsHome.reading', 'Reading every host…')}
            count={2}
          />
        ) : teams.length === 0 ? (
          <p data-teams-home-empty="" className="px-3 text-xs text-muted-foreground">
            {unread.length > 0
              ? translate('teamsHome.emptyPartial', 'No team runs on the hosts that answered.')
              : translate('teamsHome.empty', 'No project runs a team on any host yet.')}
          </p>
        ) : (
          <div className="flex flex-col gap-2 px-3">
            {teams.map((lead) => (
              <TeamsHomeTeam
                key={lead.key}
                lead={lead}
                questions={asksByProject.get(lead.projectName) ?? 0}
                now={now}
                defaultOpen={teams.length === 1}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
