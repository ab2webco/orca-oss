import React from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { useTeamReadHostName } from '@/components/team-panel/team-read-host-name'
import { teamHostText } from '@/components/team-panel/team-card-text'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'

/**
 * Chats and Files read the active workspace. With an agent selected they say whose workspace that
 * is, and for an agent whose workspace this window does not hold they say so instead of showing
 * another workspace's files (ORCA-1652).
 */
export function AgentScopeGate({
  tab,
  children
}: {
  tab: 'vault' | 'explorer'
  children: React.ReactNode
}): React.JSX.Element {
  const read = useTeamSidebarAgentCard()
  const localHostName = useTeamReadHostName()
  const facts =
    read.state === 'ready' ? (read.card.role === 'lead' ? read.card.lead : read.card.member) : null
  const known = useAppStore((s) =>
    facts?.worktreeId ? s.getKnownWorktreeById(facts.worktreeId) !== undefined : false
  )
  if (!facts) {
    return <>{children}</>
  }
  if (!known) {
    return (
      <div data-agent-scope-missing={tab} className="p-3">
        <p className="break-words text-xs text-muted-foreground">
          {translate(
            'teamSidebar.agent.scopeMissing',
            '{{name}} works on {{host}}, and this window does not hold its workspace, so its files and chats are not here.',
            { name: facts.name, host: teamHostText(facts.host, localHostName) }
          )}
        </p>
      </div>
    )
  }
  return (
    <>
      <p
        data-agent-scope={tab}
        className="shrink-0 truncate border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground"
      >
        {tab === 'vault'
          ? translate('teamSidebar.agent.scopeChats', "Chats in {{name}}'s workspace", {
              name: facts.name
            })
          : translate('teamSidebar.agent.scopeFiles', "Files of {{name}}'s workspace", {
              name: facts.name
            })}
      </p>
      {children}
    </>
  )
}
