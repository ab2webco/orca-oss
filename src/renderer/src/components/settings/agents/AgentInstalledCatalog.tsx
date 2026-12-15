import { AlertTriangle, RefreshCw } from 'lucide-react'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import type { TuiAgent } from '../../../../../shared/tui-agent'
import { isTuiAgentEnabled } from '../../../../../shared/tui-agent-selection'
import {
  getTuiAgentDefaultArgs,
  getTuiAgentDefaultEnv,
  resolveTuiAgentLaunchArgs,
  resolveTuiAgentLaunchEnv
} from '../../../../../shared/tui-agent-launch-defaults'
import type { AgentCatalogEntry } from '@/lib/agent-catalog'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '../../ui/button'
import { SettingsBadge } from '../SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { AgentCliSelfUpdateNotice } from '../AgentCliSelfUpdateNotice'
import {
  ClaudeAgentTeamsAvailabilityHint,
  type resolveClaudeAgentTeamsHint
} from '../ClaudeAgentTeamsAvailabilityHint'
import type { AgentCliSelfUpdateController } from '../use-agent-cli-self-update'
import { buildCodexSessionSourceHomeControl } from '../codex-session-source-home-control'
import { AgentRow } from './AgentInstalledRow'
import { agentOffersChatChoice, agentOpensAsUpdates, agentOpensAsValue } from './agent-opens-as'
import { AGENTS_INSTALLED_SECTION_ID } from './installed-agent-choice-reveal'

type UpdateSettings = (updates: Partial<GlobalSettings>) => void | Promise<void>

export type AgentInstalledCatalogProps = {
  settings: GlobalSettings
  updateSettings: UpdateSettings
  detected: AgentCatalogEntry[]
  inProcess: AgentCatalogEntry[]
  available: AgentCatalogEntry[]
  inProcessRuntimeLabel: string
  detectionPending: boolean
  detectionFailed: boolean
  isRefreshing: boolean
  activeServerEnvironmentId: string | null
  activeServerName: string | null
  agentTeamsHint: ReturnType<typeof resolveClaudeAgentTeamsHint>
  selfUpdate: AgentCliSelfUpdateController
  onRefresh: () => void
  onSetEnabled: (agent: TuiAgent, enabled: boolean) => void
  onSaveCommand: (agent: TuiAgent, value: string) => void
  onSaveArgs: (agent: TuiAgent, value: string) => void
  onSaveEnv: (agent: TuiAgent, value: Record<string, string>) => void
}

function RefreshButton({
  isRefreshing,
  serverScoped,
  onRefresh
}: {
  isRefreshing: boolean
  serverScoped: boolean
  onRefresh: () => void
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      onClick={onRefresh}
      disabled={isRefreshing}
      title={
        serverScoped
          ? translate(
              'auto.components.settings.AgentsPane.25a41a9aad',
              'Re-detect agents installed on the active server'
            )
          : translate(
              'auto.components.settings.AgentsPane.13647f9f80',
              'Re-read your shell PATH and re-detect installed agents'
            )
      }
      className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
    >
      <RefreshCw className={cn('size-3', isRefreshing && 'animate-spin')} />
      {isRefreshing
        ? translate('auto.components.settings.AgentsPane.c9b33eb5c0', 'Refreshing…')
        : translate('auto.components.settings.AgentsPane.0d9e293a02', 'Refresh')}
    </Button>
  )
}

/** Upstream 1.4.309's Installed and Available to install cards, with our in-process list between them. */
export function AgentInstalledCatalog(props: AgentInstalledCatalogProps): React.JSX.Element {
  const { settings, updateSettings } = props
  const disabled = settings.disabledTuiAgents
  const rowFor = (agent: AgentCatalogEntry, kind: 'installed' | 'in-process' | 'available') => {
    const installed = kind === 'installed'
    const enabled = isTuiAgentEnabled(agent.id, disabled)
    return (
      <AgentRow
        agentId={agent.id}
        label={agent.label}
        homepageUrl={agent.homepageUrl}
        defaultCmd={agent.cmd}
        defaultArgs={getTuiAgentDefaultArgs(agent.id)}
        defaultEnv={getTuiAgentDefaultEnv(agent.id)}
        isDetected={installed}
        inProcessNote={
          kind === 'in-process'
            ? translate(
                'auto.components.settings.AgentsPane.runsInProcessNote',
                'Runs in-process on {{value0}}: teammates stay in the same Claude pane. Nothing to install.',
                { value0: props.inProcessRuntimeLabel }
              )
            : undefined
        }
        isEnabled={enabled}
        opensAs={
          installed && agentOffersChatChoice(agent.id)
            ? {
                value: agentOpensAsValue(settings, agent.id),
                onChange: (value) =>
                  void updateSettings(agentOpensAsUpdates(settings, agent.id, value))
              }
            : undefined
        }
        cmdOverride={installed ? settings.agentCmdOverrides?.[agent.id] : undefined}
        argsOverride={resolveTuiAgentLaunchArgs(agent.id, settings.agentDefaultArgs ?? {})}
        envOverride={resolveTuiAgentLaunchEnv(agent.id, settings.agentDefaultEnv ?? {})}
        onSetEnabled={(next) => props.onSetEnabled(agent.id, next)}
        onSaveOverride={(value) => (installed ? props.onSaveCommand(agent.id, value) : undefined)}
        onSaveArgs={(value) => props.onSaveArgs(agent.id, value)}
        onSaveEnv={(value) => props.onSaveEnv(agent.id, value)}
        sessionSourceHome={
          installed && agent.id === 'codex'
            ? buildCodexSessionSourceHomeControl(settings, updateSettings)
            : undefined
        }
      />
    )
  }
  return (
    <>
      <section
        id={AGENTS_INSTALLED_SECTION_ID}
        tabIndex={-1}
        data-agent-inventory-state={
          props.detectionFailed ? 'failed' : props.detectionPending ? 'pending' : 'ready'
        }
        className="space-y-10 scroll-mt-8 outline-none"
      >
        {props.detected.length > 0 ? (
          <SettingsGroup
            title={
              <span className="flex flex-wrap items-center gap-2">
                {translate('auto.components.settings.AgentsPane.02e0143be5', 'Installed')}
                <SettingsBadge tone="accent">
                  {props.detected.length}{' '}
                  {translate('auto.components.settings.AgentsPane.ed3e110e61', 'detected')}
                </SettingsBadge>
                {props.activeServerName ? (
                  <SettingsBadge tone="muted">
                    {translate('auto.components.settings.AgentsPane.03e1a5081a', 'on {{value0}}', {
                      value0: props.activeServerName
                    })}
                  </SettingsBadge>
                ) : null}
              </span>
            }
            action={
              <RefreshButton
                isRefreshing={props.isRefreshing}
                serverScoped={props.activeServerEnvironmentId !== null}
                onRefresh={props.onRefresh}
              />
            }
          >
            {props.detected.map((agent) => (
              <div key={agent.id}>
                {rowFor(agent, 'installed')}
                <AgentCliSelfUpdateNotice
                  status={props.selfUpdate.statusByAgentId.get(agent.id) ?? null}
                  onRepair={props.selfUpdate.repair}
                />
                {agent.id === 'claude-agent-teams' ? (
                  <ClaudeAgentTeamsAvailabilityHint reason={props.agentTeamsHint} />
                ) : null}
              </div>
            ))}
          </SettingsGroup>
        ) : null}

        {props.inProcess.length > 0 ? (
          <SettingsGroup
            title={
              <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                {translate(
                  'auto.components.settings.AgentsPane.runsInProcessTitle',
                  'Runs in-process'
                )}
                <SettingsBadge tone="muted">
                  {props.inProcess.length}{' '}
                  {translate('auto.components.settings.AgentsPane.024bd95089', 'agents')}
                </SettingsBadge>
              </span>
            }
          >
            {props.inProcess.map((agent) => (
              <div key={agent.id}>{rowFor(agent, 'in-process')}</div>
            ))}
          </SettingsGroup>
        ) : null}

        {props.available.length > 0 ? (
          <SettingsGroup
            title={
              <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                {translate(
                  'auto.components.settings.AgentsPane.e8da2af684',
                  'Available to install'
                )}
                <SettingsBadge tone="muted">
                  {props.available.length}{' '}
                  {translate('auto.components.settings.AgentsPane.024bd95089', 'agents')}
                </SettingsBadge>
              </span>
            }
          >
            {props.available.map((agent) => (
              <div key={agent.id}>
                {rowFor(agent, 'available')}
                {agent.id === 'claude-agent-teams' ? (
                  <ClaudeAgentTeamsAvailabilityHint reason={props.agentTeamsHint} />
                ) : null}
              </div>
            ))}
          </SettingsGroup>
        ) : null}
      </section>

      {props.detectionPending && !props.detectionFailed ? (
        <div className="flex items-center justify-center rounded-md border border-dashed border-border/50 py-6 text-sm text-muted-foreground">
          {translate(
            'auto.components.settings.AgentsPane.d83834f5e6',
            'Detecting installed agents…'
          )}
        </div>
      ) : null}

      {props.detectionFailed ? (
        <div className="flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            {translate(
              'auto.components.settings.AgentsPane.remoteDetectionFailed',
              'Couldn’t detect installed agents. Check the host connection and try again.'
            )}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={props.onRefresh}
            className="h-6 shrink-0 gap-1.5 px-2 text-destructive hover:text-destructive"
          >
            <RefreshCw className="size-3" />
            {translate('auto.components.settings.AgentsPane.retryDetection', 'Retry')}
          </Button>
        </div>
      ) : null}
    </>
  )
}
