import React, { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { useGameInboxThreads } from '@/components/game-inbox/useGameInboxThreads'
import { GameInboxThreadMessages } from '@/components/game-inbox/GameInboxThreadsView'
import type { GameInboxThread } from '../../../../shared/orchestrator-game-inbox-threads'
import { useNow } from '@/components/dashboard/useNow'
import { teamAgeText } from '@/components/team-panel/team-card-text'
import { AgentHomeSection } from './agent-home-parts'

const NO_NAMES: SenderNames = { lead: null, member: null }
import { useLeadInboxScope } from './use-lead-inbox-scope'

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
  showTicket
}: {
  thread: GameInboxThread
  names: SenderNames
  /** Off on a member's Home, whose header already names the ticket. */
  showTicket: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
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
              {showTicket
                ? thread.ticket
                : last
                  ? senderOf(last.from, thread.ticket, names)
                  : thread.ticket}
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

/** Threads as a Home section: the Inbox's Threads, now on the Home of whom they concern (ORCA-1652). */
export function AgentHomeThreads({
  threads,
  names = NO_NAMES,
  showTicket = true
}: {
  threads: readonly GameInboxThread[]
  names?: SenderNames
  showTicket?: boolean
}): React.JSX.Element | null {
  if (threads.length === 0) {
    return null
  }
  return (
    <AgentHomeSection
      id="messages"
      title={translate('teamSidebar.agent.messages', 'Messages')}
      aside={<span className="tabular-nums">{threads.length}</span>}
    >
      <ul className="flex flex-col">
        {threads.map((thread) => (
          <ThreadRow key={thread.ticket} thread={thread} names={names} showTicket={showTicket} />
        ))}
      </ul>
    </AgentHomeSection>
  )
}

/** A member's mail with the lead, read from the lead's board. */
export function MemberHomeMessages({
  leadWorktreeId,
  ticket,
  names
}: {
  leadWorktreeId: string | null
  ticket: string | null
  names: SenderNames
}): React.JSX.Element | null {
  const scope = useLeadInboxScope(ticket ? leadWorktreeId : null)
  const read = useGameInboxThreads(scope, true)
  return (
    <AgentHomeThreads
      threads={read.threads.filter((one) => one.ticket === ticket)}
      names={names}
      showTicket={false}
    />
  )
}
