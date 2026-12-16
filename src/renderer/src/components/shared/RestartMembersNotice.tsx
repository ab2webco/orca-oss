import React, { useEffect, useState } from 'react'
import { translate } from '@/i18n/i18n'

type LiveMember = { sessionId: string; name: string }

/** Names the lead's members a daemon restart would stop, and says Cancel keeps them (ORCA-1766). */
export function RestartMembersNotice(): React.JSX.Element | null {
  const [members, setMembers] = useState<LiveMember[]>([])
  useEffect(() => {
    let current = true
    void window.api.pty.management
      .liveMembers?.()
      .then((result) => {
        if (current) {
          setMembers(result.members)
        }
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [])
  if (members.length === 0) {
    return null
  }
  return (
    <div className="rounded-md border border-status-warning/40 p-2" data-testid="restart-live-members">
      <div className="font-medium">
        {translate(
          'auto.components.shared.RestartMembersNotice.title',
          'Members still working would stop: {{value0}}',
          { value0: members.length }
        )}
      </div>
      <ul className="mt-1 list-disc pl-4">
        {members.map((member) => (
          <li key={member.sessionId}>{member.name}</li>
        ))}
      </ul>
      <div className="mt-1">
        {translate(
          'auto.components.shared.RestartMembersNotice.keep',
          'Cancel keeps them running; restart only when they are done.'
        )}
      </div>
    </div>
  )
}
