import React, { useMemo, useState } from 'react'
import { ChevronRight, CircleHelp, Crown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import { teamAgeText } from '@/components/team-panel/team-card-text'
import {
  gameInboxTargetOf,
  type GameInboxScope
} from '@/components/game-inbox/game-owner-questions-client'
import { useGameInboxThreads } from '@/components/game-inbox/useGameInboxThreads'
import { GameTeamComposer } from '@/components/game-inbox/GameTeamComposer'
import type { GameTeamPost } from '../../../../shared/orchestrator-game-team-thread'
import {
  teamSidebarLeadName,
  teamSidebarLeadStatus,
  type TeamSidebarLeadRow
} from './team-sidebar-leads'
import { selectTeamSidebarLead } from './TeamSidebarLeads'
import { teamsHomeTeamLine } from './teams-home-text'

const NO_MEMBERS: readonly never[] = []
// Why four: enough to read where the conversation stands; the whole thread is the lead's Bandeja.
const SHOWN_POSTS = 4

function leadNameOf(lead: TeamSidebarLeadRow): string {
  return teamSidebarLeadName(lead, null) ?? translate('teamSidebar.noLead.unnamed', 'The lead')
}

/** The person's words with the lead and the lead's own: members' reports and system notes stay in Bandeja. */
export function teamsHomeConversationOf(posts: readonly GameTeamPost[]): GameTeamPost[] {
  return posts
    .filter((post) => post.author.kind === 'lead' || post.author.kind === 'owner')
    .slice(-SHOWN_POSTS)
}

function authorOf(post: GameTeamPost, leadName: string): string {
  switch (post.author.kind) {
    case 'lead':
      return leadName
    case 'owner':
      return translate('teamsHome.thread.you', 'You')
    case 'member':
      return post.author.ticket
    case 'other':
      return post.author.label
  }
}

/** The last words between the person and one lead, and the field to write to it (ORCA-1783). */
function TeamsHomeConversation({ lead, now }: { lead: TeamSidebarLeadRow; now: number }) {
  const worktreeId = lead.worktreeId
  const scope = useMemo<GameInboxScope | null>(
    () => (worktreeId ? { target: gameInboxTargetOf(lead.hostId), worktreeId } : null),
    [lead.hostId, worktreeId]
  )
  const threads = useGameInboxThreads(scope, true)
  const leadName = leadNameOf(lead)
  const posts = teamsHomeConversationOf(threads.team.posts)
  if (!scope) {
    return (
      <p className="px-3 pb-3 text-xs text-muted-foreground">
        {translate(
          'teamsHome.thread.noWorktree',
          'This lead’s host does not say where it runs, so it cannot take messages from here.'
        )}
      </p>
    )
  }
  return (
    <div data-teams-home-thread={lead.key} className="flex flex-col gap-2 px-3 pb-3">
      {posts.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {translate('teamsHome.thread.empty', 'No messages with {{name}} yet.', {
            name: leadName
          })}
        </p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {posts.map((post) => (
            <li key={post.id} data-teams-home-post={post.author.kind} className="min-w-0 text-xs">
              <span className="flex items-baseline gap-1.5">
                <span
                  className={cn(
                    'font-medium',
                    post.author.kind === 'owner' ? 'text-muted-foreground' : 'text-foreground'
                  )}
                >
                  {authorOf(post, leadName)}
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {teamAgeText(Date.parse(post.at) || now, now)}
                </span>
              </span>
              <span className="line-clamp-2 break-words text-muted-foreground">
                {post.subject && post.body
                  ? `${post.subject}. ${post.body}`
                  : post.subject || post.body}
              </span>
            </li>
          ))}
        </ol>
      )}
      <GameTeamComposer
        members={NO_MEMBERS}
        mentions={false}
        ticket={null}
        onPost={(post) => threads.post(post)}
      />
    </div>
  )
}

/** One project's team: its lead, where it runs, its members, and the conversation with its lead. */
export function TeamsHomeTeam({
  lead,
  questions,
  now,
  defaultOpen
}: {
  lead: TeamSidebarLeadRow
  /** Open questions this project's lead asked the person. */
  questions: number
  now: number
  defaultOpen: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  const paneState = useAppStore((s) =>
    lead.paneKey ? (s.agentStatusByPaneKey.get(lead.paneKey)?.state ?? null) : null
  )
  const status = teamSidebarLeadStatus(lead, paneState, null)
  const localHostName = useLocalHostName()
  const detail = [leadNameOf(lead), lead.hostLabel ?? localHostName, teamsHomeTeamLine(lead)]
    .filter(Boolean)
    .join(', ')
  return (
    <div
      data-teams-home-team={lead.key}
      data-open={open ? 'true' : undefined}
      className="rounded-lg border border-border bg-background"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((before) => !before)}
        className="flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span className="grid w-3.5 shrink-0 place-items-center">
            {status ? <TeamStatusMark status={status} /> : null}
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <Crown className="size-3 shrink-0 text-foreground" aria-hidden="true" />
            <b className="truncate text-[13px] font-medium text-foreground">{lead.projectName}</b>
          </span>
          {questions > 0 ? (
            <span
              data-teams-home-team-asks={questions}
              className="flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-destructive"
            >
              <CircleHelp className="size-3.5" aria-hidden="true" />
              {questions}
            </span>
          ) : null}
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
            {lead.since !== null ? teamAgeText(lead.since, now) : null}
          </span>
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none',
              open && 'rotate-90'
            )}
            aria-hidden="true"
          />
        </span>
        {/* Why its own full-width row: the counts are the line's point, and a narrow sidebar cut them first. */}
        <span className="break-words pl-5.5 text-[11.5px] text-muted-foreground">{detail}</span>
      </button>
      {open ? (
        <>
          <TeamsHomeConversation lead={lead} now={now} />
          <div className="flex justify-end border-t border-border px-2 py-1.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-teams-home-open-team={lead.key}
              onClick={() => selectTeamSidebarLead(lead)}
            >
              {translate('teamsHome.team.open', 'Open the team')}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}
