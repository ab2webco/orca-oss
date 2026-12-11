import React, { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { useGameInboxThreads } from '@/components/game-inbox/useGameInboxThreads'
import { GameInboxThreadMessages } from '@/components/game-inbox/GameInboxThreadsView'
import type { GameInboxThread } from '../../../../shared/orchestrator-game-inbox-threads'
import { useNow } from '@/components/dashboard/useNow'
import { teamAgeText } from '@/components/team-panel/team-card-text'

import { useLeadInboxScope } from './use-lead-inbox-scope'
import { openLeadInbox } from './team-sidebar-lead-home'

function messagesText(count: number): string {
  return count === 1
    ? translate('auto.components.game-inbox.GameInboxThreadsView.messageOne', '1 message')
    : translate(
        'auto.components.game-inbox.GameInboxThreadsView.messageMany',
        '{{count}} messages',
        {
          count
        }
      )
}

/** Who wrote a message, by name: the lead's, the member's, else the handle as sent. */
type SenderNames = { lead: string | null; member: string | null }

function senderOf(from: string, ticket: string, names: SenderNames): string {
  if (from === 'lead') {
    return names.lead ?? translate('teamPanel.lead.badge', 'Lead')
  }
  return from === ticket && names.member ? names.member : from
}

function ThreadRow({
  thread,
  names,
  initiallyOpen
}: {
  thread: GameInboxThread
  names: SenderNames
  initiallyOpen: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(initiallyOpen)
  const now = useNow(30_000)
  const last = thread.messages.at(-1) ?? null
  const at = last ? Date.parse(last.at) : Number.NaN
  return (
    <li data-agent-home-thread={thread.ticket} className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        data-testid={`game-inbox-thread-${thread.ticket}`}
        onClick={() => setOpen((value) => !value)}
        className="flex min-w-0 items-start gap-1.5 rounded-md py-1 text-left text-xs hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <ChevronRight
          aria-hidden
          className={cn('mt-0.5 size-3.5 shrink-0 text-muted-foreground', open && 'rotate-90')}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="shrink-0 font-medium text-foreground">
              {last ? senderOf(last.from, thread.ticket, names) : thread.ticket}
            </span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {last?.subject || thread.last}
            </span>
            {Number.isNaN(at) ? null : (
              <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                {teamAgeText(at, now)}
              </span>
            )}
          </span>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {messagesText(thread.messages.length)}
          </span>
        </span>
      </button>
      {open ? (
        // Why a fixed height: the thread is virtualized and needs its own scroll box.
        <div className="-mx-3 flex h-72 flex-col border-y border-border">
          <GameInboxThreadMessages thread={thread} />
        </div>
      ) : null}
    </li>
  )
}

/**
 * Bandeja's threads, one row each: who wrote last, by name, the last subject and its age; the
 * team's one home of messages (ORCA-1652).
 */
export function AgentHomeThreads({
  threads,
  memberNames,
  leadName,
  openThread
}: {
  threads: readonly GameInboxThread[]
  /** Each member's name by its ticket, so a row names who wrote and not a ticket. */
  memberNames: ReadonlyMap<string, string>
  leadName: string
  /** A thread to open on arrival, by its ticket. */
  openThread: string | null
}): React.JSX.Element | null {
  if (threads.length === 0) {
    return null
  }
  return (
    <ul data-agent-home-section="messages" className="flex flex-col px-3">
      {threads.map((thread) => (
        <ThreadRow
          key={thread.ticket}
          thread={thread}
          names={{ lead: leadName, member: memberNames.get(thread.ticket) ?? null }}
          initiallyOpen={thread.ticket === openThread}
        />
      ))}
    </ul>
  )
}

/** A member's mail with the lead: a count that opens its thread in Bandeja, where messages live. */
export function MemberHomeMessages({
  lead,
  ticket
}: {
  lead: { paneKey: string; worktreeId: string | null }
  ticket: string | null
}): React.JSX.Element | null {
  const scope = useLeadInboxScope(ticket ? lead.worktreeId : null)
  const read = useGameInboxThreads(scope, true)
  const thread = read.threads.find((one) => one.ticket === ticket) ?? null
  if (!thread) {
    return null
  }
  return (
    <button
      type="button"
      data-agent-home-messages-link=""
      onClick={() => openLeadInbox(lead, 'messages', thread.ticket)}
      className="mx-2 mt-1 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <span className="font-medium text-foreground">
        {translate('teamSidebar.agent.messages', 'Messages')}
      </span>
      <span className="tabular-nums text-muted-foreground">{thread.messages.length}</span>
      <ChevronRight aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}
