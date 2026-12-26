import React from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useAgentHomeEmptyShown } from './agent-home-empty-shown'

/**
 * A team with no members: only the action that starts work, since the missing rows already say
 * there are none; at 220 px "No agents yet" beside it was cut in Spanish (ORCA-1783).
 */
export function TeamSidebarNoAgents({ leadKey }: { leadKey: string }): React.JSX.Element | null {
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  // Why: the lead's Home on the right offers the same action; one place is enough while it shows.
  const homeOffersIt = useAgentHomeEmptyShown(leadKey)
  if (homeOffersIt) {
    return null
  }
  return (
    <div data-team-sidebar-no-agents="" className="flex min-w-0 px-3 py-1">
      <Button
        type="button"
        variant="link"
        size="xs"
        data-team-sidebar-start-work=""
        className="h-auto min-w-0 whitespace-normal px-0 text-left text-xs"
        onClick={() => openTaskPage()}
      >
        {translate('teamSidebar.add.fromTicket', 'Start from a ticket')}
      </Button>
    </div>
  )
}
