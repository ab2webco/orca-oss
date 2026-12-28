import React from 'react'
import { useTranslation } from 'react-i18next'
import { TeamReadError } from '@/components/team-panel/team-panel-read-error'
import { Copy, ExternalLink, MoreHorizontal, UserRound } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { statusToneTextClass } from '@/components/status-tone'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { teamStatusTone } from '@/components/team-panel/team-card-text'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import {
  TeamPanelQueueSection,
  teamQueueEntriesOf
} from '@/components/team-panel/team-panel-queue-section'
import { useTeamLeadPrompt } from '@/components/team-panel/use-team-lead-prompt'
import type {
  TeamMemberCard,
  TeamPanelGameModel,
  TeamPrRow,
  TeamQueueEntry
} from '../../../../shared/team-panel-model-types'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import { AgentHomeNote } from './agent-home-parts'
import { AgentHomeSkeleton } from './team-sidebar-skeleton'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { teamMemberSelectionOf } from './team-sidebar-model'

/** Why a PR is in its status, as the PRs tab and the Team thread's PR card say it. */
export function teamPrReasonText(reason: TeamPrRow['reason']): string {
  switch (reason) {
    case 'checksFailed':
      return translate('teamPanel.prs.reason.checksFailed', 'Check failed')
    case 'checksUnknown':
      return translate('teamPanel.prs.reason.checksUnknown', 'CI unknown')
    case 'conflict':
      return translate('teamPanel.prs.reason.conflict', 'Conflict')
    case 'inReview':
      return translate('teamPanel.prs.reason.inReview', 'In review')
    case 'ready':
      return translate('teamPanel.prs.reason.ready', 'Ready')
    case 'findingsOpen':
      return translate('teamPanel.prs.reason.findingsOpen', 'Findings open')
    case 'reviewing':
      return translate('teamPanel.prs.reason.reviewing', 'Reviewing')
    case 'unreviewed':
      return translate('teamPanel.prs.reason.unreviewed', 'Needs review')
    case 'waitsForOwner':
      return translate('teamPanel.prs.reason.waitsForOwner', 'Waits for you')
    case 'draft':
      return translate('teamPanel.prs.reason.draft', 'Draft')
    case 'merged':
      return translate('teamPanel.prs.reason.merged', 'Merged')
    case 'closed':
      return translate('teamPanel.prs.reason.closed', 'Closed')
  }
}

function PrActions({
  row,
  member
}: {
  row: TeamPrRow
  member: TeamMemberCard | null
}): React.JSX.Element {
  const label = translate('teamSidebar.prs.actions', 'Actions for {{pr}}', { pr: row.label })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          data-team-pr-actions={row.label}
          aria-label={label}
          className="text-muted-foreground hover:text-foreground"
        >
          <MoreHorizontal className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => window.open(row.url, '_blank', 'noopener')}>
          <ExternalLink className="size-3.5" />
          {translate('teamSidebar.prs.open', 'Open the PR')}
        </DropdownMenuItem>
        {member ? (
          <DropdownMenuItem onSelect={() => selectTeamSidebarRow(teamMemberSelectionOf(member))}>
            <UserRound className="size-3.5" />
            {translate('teamSidebar.prs.openMember', 'Open {{name}}', { name: member.name })}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => void window.api.ui.writeClipboardText(row.url)}>
          <Copy className="size-3.5" />
          {translate('teamSidebar.prs.copyLink', 'Copy link')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PrRow({
  row,
  member
}: {
  row: TeamPrRow
  member: TeamMemberCard | null
}): React.JSX.Element {
  const tone = teamStatusTone(row.status)
  const facts = [member ? member.name : translate('teamSidebar.prs.noMember', 'No member')]
  return (
    <li
      data-team-pr={row.label}
      className="group/pr flex min-w-0 items-start gap-2 px-3 py-1.5 hover:bg-accent/50"
    >
      <a
        href={row.url}
        target="_blank"
        rel="noreferrer"
        className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-baseline gap-1.5 text-[12.5px]">
          <code className="flex-none font-mono text-[11.5px] text-muted-foreground">
            {row.label}
          </code>
          <span className="min-w-0 flex-1 truncate text-foreground">{row.title}</span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted-foreground">
          <span
            data-team-pr-reason={row.reason}
            className={cn('inline-flex items-center gap-1', {
              [statusToneTextClass(tone)]: row.status !== 'idle'
            })}
          >
            <TeamStatusMark status={row.status} />
            {teamPrReasonText(row.reason)}
          </span>
          {facts.map((fact) => (
            <span key={fact} className="truncate">
              {` · ${fact}`}
            </span>
          ))}
        </span>
      </a>
      <PrActions row={row} member={member} />
    </li>
  )
}

function PrList({
  team,
  queue
}: {
  team: TeamPanelGameModel
  queue: readonly TeamQueueEntry[]
}): React.JSX.Element | null {
  const send = useTeamLeadPrompt()
  if (team.prs === null || team.prs.kind === 'unavailable') {
    if (queue.length > 0) {
      return null
    }
    return (
      <p data-team-prs-empty="" className="px-3 py-2 text-xs text-muted-foreground">
        {translate('teamSidebar.prs.unavailable', 'This project has no PRs to show.')}
      </p>
    )
  }
  if (team.prs.kind === 'loading') {
    return <AgentHomeSkeleton label={translate('teamSidebar.agent.loading', 'Reading the team…')} />
  }
  if (team.prs.kind === 'error') {
    return (
      <p data-team-pr-failure="" role="status" className="px-3 py-2 text-xs text-destructive">
        {`${translate('teamPanel.tabs.prs.errorTitle', 'Could not read pull requests')} · ${team.prs.message}`}
      </p>
    )
  }
  const { total, listUrl, listAction } = team.prs.value
  // Why apart: a queued PR reads once, in the queue's order above, with its place and state.
  const queued = new Set(queue.map((entry) => entry.url))
  const rows = team.prs.value.rows.filter((row) => !queued.has(row.url))
  const more = total > team.prs.value.rows.length
  const viewAll = translate('teamPanel.prs.viewAll', 'View all {{count}}', { count: total })
  return (
    <div className="flex flex-col">
      {rows.length === 0 && queue.length === 0 ? (
        <p data-team-prs-empty="" className="px-3 py-2 text-xs text-muted-foreground">
          {translate('teamPanel.tabs.prs.emptyTitle', 'You have no open PRs')}
        </p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((row) => (
            <PrRow
              key={row.url}
              row={row}
              member={team.members.find((one) => one.paneKey === row.memberKey) ?? null}
            />
          ))}
        </ul>
      )}
      {more && listAction && send ? (
        <button
          type="button"
          data-team-pr-more=""
          className="px-3 py-2 text-left text-xs text-muted-foreground hover:text-foreground hover:underline"
          onClick={() => void send(listAction.id, listAction.prompt, listAction.label)}
        >
          {viewAll}
        </button>
      ) : more && listUrl ? (
        <a
          data-team-pr-more=""
          href={listUrl}
          target="_blank"
          rel="noreferrer"
          className="px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:underline"
        >
          {viewAll}
        </a>
      ) : null}
    </div>
  )
}

/** The queue first, in its order, whatever the PR list's read says; then the other open PRs. */
function TeamPrs({ team }: { team: TeamPanelGameModel }): React.JSX.Element {
  const queue = teamQueueEntriesOf(team)
  return (
    <div className="flex flex-col">
      <TeamPanelQueueSection entries={queue} limit={queue.length} />
      <PrList team={team} queue={queue} />
    </div>
  )
}

/** PRs: the project's one home of its pull requests, each with its member, CI, review and queue place (ORCA-1652). */
export default function AgentPrsPanel(): React.JSX.Element {
  // Why: the right sidebar is a memo boundary; without its own subscription PRs keeps its boot language.
  useTranslation()
  const read = useTeamSidebarAgentCard()
  if (read.state === 'loading') {
    return (
      <div data-team-prs="" data-team-prs-state="loading">
        <AgentHomeSkeleton label={translate('teamSidebar.agent.loading', 'Reading the team…')} />
      </div>
    )
  }
  if (read.state === 'error') {
    return (
      <div data-team-prs="" data-team-prs-state="error">
        <TeamReadError retry={read.retry} />
      </div>
    )
  }
  if (read.state !== 'ready') {
    return (
      <div data-team-prs="" data-team-prs-state={read.state} className="p-3">
        <AgentHomeNote>
          {translate('teamSidebar.agent.none', 'Select the lead or a member in Team.')}
        </AgentHomeNote>
      </div>
    )
  }
  return (
    <div
      data-team-prs=""
      className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-3 pt-1.5 scrollbar-sleek"
    >
      <TeamPrs team={read.team} />
    </div>
  )
}
