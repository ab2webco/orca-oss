import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, LoaderCircle, Server } from 'lucide-react'
import type { AgentMcpServersRead } from '../../../../shared/agent-mcp-servers'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { localHostDisplayLabel } from '@/lib/local-host-display-label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { OrcaMcpServersSection } from './OrcaMcpServersSection'
import {
  MCP_AGENT_LABELS,
  agentMcpServerCountsOf,
  agentMcpServerRowsOf,
  movableAgentMcpServersOf
} from './mcp-servers-pane-model'
import { McpMoveNotice } from './McpMoveNotice'
import { useAgentMcpMove } from './use-agent-mcp-move'
import { Button } from '@/components/ui/button'

const THIS_COMPUTER = 'local'

export function McpServersPane(): React.JSX.Element {
  const sshStates = useAppStore((s) => s.sshConnectionStates)
  const sshLabels = useAppStore((s) => s.sshTargetLabels)
  const connectedHosts = useMemo(
    () =>
      [...sshStates]
        .filter(([, state]) => state.status === 'connected')
        .map(([id]) => ({ id, label: sshLabels.get(id) ?? id })),
    [sshLabels, sshStates]
  )
  const [host, setHost] = useState(THIS_COMPUTER)
  const [read, setRead] = useState<AgentMcpServersRead | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  // Why: a host that disconnected falls back to this computer instead of showing a stale list.
  const activeHost =
    host === THIS_COMPUTER || connectedHosts.some((one) => one.id === host) ? host : THIS_COMPUTER

  const load = useCallback(async (): Promise<void> => {
    setRead(null)
    setFailure(null)
    try {
      setRead(
        await window.api.agentMcpServers.list(
          activeHost === THIS_COMPUTER ? undefined : { connectionId: activeHost }
        )
      )
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }, [activeHost])

  useEffect(() => {
    void load()
  }, [load])

  // Why a key: after a move, "Yours" must read its store again.
  const [yoursKey, setYoursKey] = useState(0)
  const { move, notice } = useAgentMcpMove({
    connectionId: activeHost === THIS_COMPUTER ? null : activeHost,
    onMoved: () => {
      void load()
      setYoursKey((one) => one + 1)
    }
  })
  const movable = movableAgentMcpServersOf(read?.servers ?? [])
  const rows = useMemo(() => agentMcpServerRowsOf(read?.servers ?? []), [read])
  const counts = agentMcpServerCountsOf(read?.servers ?? [])

  return (
    <div className="space-y-4">
      {connectedHosts.length > 0 ? (
        <Select value={activeHost} onValueChange={setHost}>
          <SelectTrigger
            size="sm"
            aria-label={translate('auto.components.settings.mcpServers.host', 'Host')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={THIS_COMPUTER}>{localHostDisplayLabel()}</SelectItem>
            {connectedHosts.map((one) => (
              <SelectItem key={one.id} value={one.id}>
                {one.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      <section className="rounded-md border border-border/50 bg-muted/20">
        <div className="flex items-start justify-between gap-3 border-b border-border/50 px-3 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-semibold">
              {translate('auto.components.settings.mcpServers.inYourAgents', 'In your agents')}
            </h3>
            <p className="text-xs text-muted-foreground">
              {read === null && failure === null
                ? translate(
                    'auto.components.settings.mcpServers.loading',
                    'Reading your agents’ configs…'
                  )
                : counts
                  ? translate(
                      'auto.components.settings.mcpServers.found',
                      'Servers found in {{value0}}',
                      {
                        value0: counts
                      }
                    )
                  : translate(
                      'auto.components.settings.mcpServers.none',
                      'No servers found in your agents.'
                    )}
            </p>
          </div>
          {movable.length > 0 ? (
            <Button variant="outline" size="sm" onClick={() => void move(movable)}>
              {translate('auto.components.settings.mcpServers.moveAll', 'Move all to Orca')}
            </Button>
          ) : null}
          {read === null && failure === null ? (
            <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
          ) : null}
        </div>

        {failure !== null ? (
          <p className="flex items-start gap-2 px-3 py-2.5 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{failure}</span>
          </p>
        ) : null}
        {read?.unreadable.map((one) => (
          <p
            key={one.agent}
            className="flex items-start gap-2 border-b border-border/50 px-3 py-2.5 text-xs text-muted-foreground"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {MCP_AGENT_LABELS[one.agent]}{' '}
              {translate(
                'auto.components.settings.mcpServers.unreadable',
                'config could not be read:'
              )}{' '}
              {one.reason}
            </span>
          </p>
        ))}

        <ul className="divide-y divide-border/50">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-3 px-3 py-2.5">
              <Server className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{row.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {row.projectName === null
                    ? row.agentLabel
                    : translate(
                        'auto.components.settings.mcpServers.agentOnlyIn',
                        '{{value0}} · Only in {{value1}}',
                        {
                          value0: row.agentLabel,
                          value1: row.projectName
                        }
                      )}
                </div>
              </div>
              {row.projectName === null ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  onClick={() => void move([{ agent: row.agent, names: [row.name] }])}
                >
                  {translate('auto.components.settings.mcpServers.moveOne', 'Move to Orca')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {notice ? <McpMoveNotice notice={notice} isRemote={activeHost !== THIS_COMPUTER} /> : null}
      </section>

      <OrcaMcpServersSection key={yoursKey} />
    </div>
  )
}
