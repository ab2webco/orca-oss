import React from 'react'
import { translate } from '@/i18n/i18n'
import type { ExecutionHostId } from '../../../../shared/execution-host'
import { AgentHomeNote } from './agent-home-parts'
import { useTeamSidebarHostLabel } from './team-sidebar-host-label'

/**
 * A live member whose workspace this window does not hold: its Home says where it works, in the
 * words Chats and Files use, instead of calling it gone from its team (ORCA-1783).
 */
export function AgentHomeElsewhere({
  name,
  hostId
}: {
  name: string
  hostId: ExecutionHostId
}): React.JSX.Element {
  const hostLabel = useTeamSidebarHostLabel()
  return (
    <div data-agent-home="" data-agent-home-state="elsewhere" className="p-3">
      <AgentHomeNote>
        {translate(
          'teamSidebar.agent.scopeMissing',
          '{{name}} works on {{host}}, and this window does not hold its workspace, so its files and chats are not here.',
          { name, host: hostLabel(hostId) }
        )}
      </AgentHomeNote>
    </div>
  )
}
