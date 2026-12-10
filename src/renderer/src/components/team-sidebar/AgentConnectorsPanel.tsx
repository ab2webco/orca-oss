import React, { useEffect, useState } from 'react'
import { Cable, Server } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/runtime-rpc-client'
import { gameInboxTargetOf } from '@/components/game-inbox/game-owner-questions-client'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import type { TeamAgentFacts } from '../../../../shared/team-panel-model-types'
import { AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { agentMcpParamsOf, agentMcpViewOf, type AgentMcpView } from './agent-mcp-inventory'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'

const MCP_READ_TIMEOUT_MS = 35_000
const GRANTS_TICKET = 'ORCA-1669'

type Read = { key: string; view: AgentMcpView } | null

/** What the agent would load, read where it runs: this host asks a paired one by name. */
function useAgentMcpView(facts: TeamAgentFacts | null, repoId: string | null): AgentMcpView | null {
  const params = facts ? agentMcpParamsOf(facts, repoId) : null
  const key = params ? JSON.stringify(params) : ''
  const [read, setRead] = useState<Read>(null)
  useEffect(() => {
    if (!key) {
      return
    }
    let cancelled = false
    callRuntimeRpc<unknown>(
      gameInboxTargetOf(LOCAL_EXECUTION_HOST_ID),
      'game.memberMcpServers',
      JSON.parse(key),
      { timeoutMs: MCP_READ_TIMEOUT_MS }
    ).then(
      (result) => !cancelled && setRead({ key, view: agentMcpViewOf(result) }),
      (error: unknown) =>
        !cancelled &&
        setRead({
          key,
          view: { kind: 'unread', reason: error instanceof Error ? error.message : null }
        })
    )
    return () => {
      cancelled = true
    }
  }, [key])
  return read?.key === key ? read.view : null
}

function NameList({ icon: Icon, names }: { icon: typeof Server; names: string[] }) {
  return (
    <ul className="flex flex-col">
      {names.map((name) => (
        <li
          key={name}
          data-agent-connector={name}
          className="flex h-7 min-w-0 items-center gap-2 rounded-md px-2 text-[12.5px] text-foreground"
        >
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{name}</span>
        </li>
      ))}
    </ul>
  )
}

/** The selected agent's MCP servers and claude.ai connectors, read-only; granting them per member is ORCA-1669. */
export default function AgentConnectorsPanel(): React.JSX.Element {
  const read = useTeamSidebarAgentCard()
  const facts =
    read.state === 'ready' ? (read.card.role === 'lead' ? read.card.lead : read.card.member) : null
  const view = useAgentMcpView(
    facts,
    read.state === 'ready' ? (read.project?.repoId ?? null) : null
  )
  return (
    <div
      data-agent-connectors=""
      data-agent-connectors-state={view?.kind ?? (facts ? 'loading' : 'none')}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-3 scrollbar-sleek"
    >
      {!facts ? (
        <div className="p-3">
          <AgentHomeNote>
            {translate('teamSidebar.agent.none', 'Select the lead or a member in Team.')}
          </AgentHomeNote>
        </div>
      ) : view === null ? (
        <div className="p-3">
          <AgentHomeNote>
            {translate('teamSidebar.agent.connectorsReading', 'Reading what {{name}} loads…', {
              name: facts.name
            })}
          </AgentHomeNote>
        </div>
      ) : view.kind === 'unread' ? (
        <div className="p-3">
          <AgentHomeNote>
            {view.reason
              ? translate(
                  'teamSidebar.agent.connectorsUnreadWhy',
                  "Orca could not read {{name}}'s connectors: {{reason}}.",
                  { name: facts.name, reason: view.reason }
                )
              : translate(
                  'teamSidebar.agent.connectorsUnread',
                  "Orca could not read {{name}}'s connectors.",
                  { name: facts.name }
                )}
          </AgentHomeNote>
        </div>
      ) : (
        <>
          <AgentHomeSection
            id="mcp-servers"
            title={translate('teamSidebar.agent.mcpServers', 'MCP servers')}
            aside={<span className="tabular-nums">{view.servers.length}</span>}
          >
            {view.servers.length > 0 ? (
              <NameList icon={Server} names={view.servers} />
            ) : (
              <AgentHomeNote>{translate('teamSidebar.agent.noneLoaded', 'None.')}</AgentHomeNote>
            )}
          </AgentHomeSection>
          <AgentHomeSection
            id="claude-connectors"
            title={translate('teamSidebar.agent.claudeConnectors', 'claude.ai connectors')}
            aside={<span className="tabular-nums">{view.connectors.length}</span>}
          >
            {view.connectors.length > 0 ? (
              <NameList icon={Cable} names={view.connectors} />
            ) : (
              <AgentHomeNote>{translate('teamSidebar.agent.noneLoaded', 'None.')}</AgentHomeNote>
            )}
          </AgentHomeSection>
          {view.account ? (
            <p className="px-3 pt-2 text-[11px] text-muted-foreground">
              {translate('teamSidebar.agent.connectorsAccount', 'Read for {{account}}.', {
                account: view.account
              })}
            </p>
          ) : null}
        </>
      )}
      <p data-agent-connectors-grants="" className="px-3 pt-3 text-[11px] text-muted-foreground">
        {translate(
          'teamSidebar.agent.connectorsGrants',
          'Read-only. Giving or taking a connector per member is {{ticket}}.',
          { ticket: GRANTS_TICKET }
        )}
      </p>
    </div>
  )
}
