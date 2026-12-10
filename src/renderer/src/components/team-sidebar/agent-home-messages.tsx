import React, { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { useGameInboxThreads } from '@/components/game-inbox/useGameInboxThreads'
import { GameInboxThreadMessages } from '@/components/game-inbox/GameInboxThreadsView'
import type { GameInboxThread } from '../../../../shared/orchestrator-game-inbox-threads'
import { AgentHomeSection } from './agent-home-parts'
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

function ThreadRow({ thread }: { thread: GameInboxThread }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <li data-agent-home-thread={thread.ticket} className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        data-testid={`game-inbox-thread-${thread.ticket}`}
        onClick={() => setOpen((value) => !value)}
        className="flex min-w-0 items-center gap-1.5 rounded-md py-1 text-left text-xs hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <ChevronRight
          aria-hidden
          className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-90')}
        />
        <span className="shrink-0 font-mono font-medium text-foreground">{thread.ticket}</span>
        <span className="ml-auto min-w-0 truncate tabular-nums text-muted-foreground">
          {messagesText(thread.messages.length)}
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
  threads
}: {
  threads: readonly GameInboxThread[]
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
          <ThreadRow key={thread.ticket} thread={thread} />
        ))}
      </ul>
    </AgentHomeSection>
  )
}

/** A member's mail with the lead, read from the lead's board. */
export function MemberHomeMessages({
  leadWorktreeId,
  ticket
}: {
  leadWorktreeId: string | null
  ticket: string | null
}): React.JSX.Element | null {
  const scope = useLeadInboxScope(ticket ? leadWorktreeId : null)
  const read = useGameInboxThreads(scope, true)
  return <AgentHomeThreads threads={read.threads.filter((one) => one.ticket === ticket)} />
}
