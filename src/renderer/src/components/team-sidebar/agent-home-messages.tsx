import React from 'react'
import { ChevronRight } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useGameInboxThreads } from '@/components/game-inbox/useGameInboxThreads'

import { useLeadInboxScope } from './use-lead-inbox-scope'
import { openLeadInbox } from './team-sidebar-lead-home'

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
