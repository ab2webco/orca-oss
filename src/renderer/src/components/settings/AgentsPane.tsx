import { ClaudeSubagentNavigationSetting } from './agents/behavior/ClaudeSubagentNavigationSetting'
import { useMemo } from 'react'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import type { TuiAgent } from '../../../../shared/tui-agent'
import { normalizeDisabledTuiAgents } from '../../../../shared/tui-agent-selection'
import {
  applyAgentPermissionMode,
  AUTO_TUI_AGENT_ARGS
} from '../../../../shared/tui-agent-permissions'
import { normalizeGlobalWindowsRuntimeDefault } from '../../../../shared/project-execution-runtime'
import { getAgentCatalog } from '@/lib/agent-catalog'
import { useDetectedAgents, type AgentDetectionTarget } from '@/hooks/useDetectedAgents'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { isPairedWebClientWindow } from '@/lib/desktop-window-chrome'
import { translateLocalExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import { AgentAwakeSetting } from './AgentAwakeSetting'
import { OrchestratorGameSetting } from './OrchestratorGameSetting'
import { GamePanelSetting } from './OrchestratorGamePanelSetting'
import { KeepControlInPlace } from './KeepControlInPlace'
import { AgentCacheTimerSection } from './AgentCacheTimerSection'
import { PreservedAgentSessionsSection } from './resume-vault/PreservedAgentSessionsSection'
import { AgentRuntimeSetting } from './AgentRuntimeSetting'
import {
  getAgentGeneratedTabTitlesDescription,
  getAgentGeneratedTabTitlesTitle
} from './agent-generated-tab-title-copy'
import { getAgentStatusHooksDescription, getAgentStatusHooksTitle } from './agent-status-hooks-copy'
import { ClaudeStatusLineItemsSetting } from './ClaudeStatusLineItemsSetting'
import { SettingsSwitchRow } from './SettingsFormControls'
import { getSettingOwnershipSummary } from './setting-ownership'
import { resolveClaudeAgentTeamsHint } from './ClaudeAgentTeamsAvailabilityHint'
import { useAgentCliSelfUpdate } from './use-agent-cli-self-update'
import {
  partitionAgentCatalogForPane,
  resolveAgentsPaneDetectionRuntime
} from './agent-in-process-runtime'
import { SettingsGroup } from './section-layout/SettingsGroup'
import { AgentDefaultSurfaceSection } from './agents/AgentDefaultSurfaceSection'
import { DefaultAgentSetting, defaultAgentSelectOptions } from './agents/DefaultAgentSetting'
import { AgentPermissionsSetting } from './agents/permissions/AgentPermissionsSetting'
import { summarizeAgentPermissions } from './agents/agent-permissions-summary'
import { AgentInstalledCatalog } from './agents/AgentInstalledCatalog'
import { AgentWorkspaceTrustSetting } from './agents/AgentWorkspaceTrustSetting'
import { CodexTerminalServerIsolationSetting } from './agents/CodexTerminalServerIsolationSetting'
import { DeleteAgentHistoryWithWorkspaceSetting } from './agents/DeleteAgentHistoryWithWorkspaceSetting'
import { AgentCliUpdateCheckSetting } from './agents/AgentCliUpdateCheckSetting'
import { createAgentAvailabilityUpdateQueue } from './agents/AgentAvailabilityControl'

export { getAgentsPaneSearchEntries } from './agents-search'
export {
  AgentAvailabilityControl,
  buildAgentAvailabilitySettingsUpdate,
  createAgentAvailabilityUpdateQueue
} from './agents/AgentAvailabilityControl'

type AgentsPaneProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  wslSupportedPlatform?: boolean
  wslAvailable?: boolean
  wslDistros?: string[]
  wslCapabilitiesLoading?: boolean
}

const enqueueAgentAvailabilityUpdate = createAgentAvailabilityUpdateQueue()

/** Settings > Agents in upstream 1.4.309's order, then the rows only Orca Lab has. */
export function AgentsPane({
  settings,
  updateSettings,
  wslSupportedPlatform,
  wslAvailable,
  wslDistros,
  wslCapabilitiesLoading
}: AgentsPaneProps): React.JSX.Element {
  // Why: the Active Server routes agent launches, so the Installed list shows what THAT host can launch.
  const activeServerEnvironmentId = settings.activeRuntimeEnvironmentId?.trim() || null
  const agentDetectionTarget = useMemo<AgentDetectionTarget>(
    () =>
      activeServerEnvironmentId
        ? { kind: 'runtime', environmentId: activeServerEnvironmentId }
        : { kind: 'local' },
    [activeServerEnvironmentId]
  )
  const {
    detectedIds: detectedList,
    detectionFailed,
    isRefreshing,
    refresh: refreshTargetAgents
  } = useDetectedAgents(agentDetectionTarget)
  const refreshLocalAgents = useAppStore((s) => s.refreshDetectedAgents)
  const activeServerName = useAppStore((s) =>
    activeServerEnvironmentId
      ? (s.runtimeEnvironments.find((environment) => environment.id === activeServerEnvironmentId)
          ?.name ?? null)
      : null
  )
  const detectedIds = useMemo<Set<string> | null>(
    () => (detectedList ? new Set(detectedList) : null),
    [detectedList]
  )
  const disabledAgents = normalizeDisabledTuiAgents(settings.disabledTuiAgents)
  const agentDefaultArgs = settings.agentDefaultArgs ?? {}
  const agentDefaultEnv = settings.agentDefaultEnv ?? {}
  const permissions = summarizeAgentPermissions(settings)
  const selfUpdate = useAgentCliSelfUpdate()

  const detectionRuntime = resolveAgentsPaneDetectionRuntime({
    hostIsWindows: wslSupportedPlatform === true,
    activeServerEnvironmentId,
    localWindowsRuntimeDefault: normalizeGlobalWindowsRuntimeDefault(
      settings.localWindowsRuntimeDefault
    )
  })
  const catalog = getAgentCatalog()
  // Why: null detection is in flight, not "every agent is installed".
  const partition = partitionAgentCatalogForPane({
    catalog,
    detectedIds,
    runtime: detectionRuntime
  })
  const agentTeamsHint = resolveClaudeAgentTeamsHint({
    detectedIds,
    disabledAgents,
    disabledByImport: settings.claudeAgentTeamsDisabledByImport,
    runtime: detectionRuntime
  })

  const savePermissions = (
    mode: Parameters<typeof applyAgentPermissionMode>[0]['mode'],
    exceptAuto?: boolean
  ): void => {
    void updateSettings(
      applyAgentPermissionMode({ mode, exceptAuto, agentDefaultArgs, agentDefaultEnv })
    )
  }
  const saveCommand = (agent: TuiAgent, value: string): void => {
    const next = { ...settings.agentCmdOverrides }
    if (value) {
      next[agent] = value
    } else {
      delete next[agent]
    }
    void updateSettings({ agentCmdOverrides: next })
  }

  return (
    <div className="space-y-10">
      <AgentDefaultSurfaceSection settings={settings} updateSettings={updateSettings} />

      <SettingsGroup
        title={translate('settings.agents.newAgentsTitle', 'New agents')}
        description={getSettingOwnershipSummary('agentLaunchDefaults').description}
      >
        <div className="py-3">
          <DefaultAgentSetting
            value={settings.defaultTuiAgent}
            loading={detectedIds === null && !detectionFailed}
            options={defaultAgentSelectOptions({
              installed: partition.detected,
              disabledTuiAgents: disabledAgents,
              savedDefault: settings.defaultTuiAgent,
              catalog
            })}
            onChange={(agent) => void updateSettings({ defaultTuiAgent: agent })}
          />
        </div>
        <div className="py-3">
          <AgentPermissionsSetting
            mode={permissions.mode}
            nonAutoMode={permissions.nonAutoMode}
            majorityMode={permissions.majorityMode}
            autoAgentLabels={catalog
              .filter((agent) => agent.id in AUTO_TUI_AGENT_ARGS)
              .map((agent) => agent.label)}
            onChange={(mode) => savePermissions(mode)}
            onChangeNonAuto={(mode) => savePermissions(mode, true)}
          />
        </div>
      </SettingsGroup>

      <AgentInstalledCatalog
        settings={settings}
        updateSettings={updateSettings}
        detected={partition.detected}
        inProcess={partition.inProcess}
        available={partition.available}
        inProcessRuntimeLabel={detectionRuntime === 'wsl' ? 'WSL' : 'Windows'}
        detectionPending={detectedIds === null}
        detectionFailed={detectionFailed}
        isRefreshing={isRefreshing}
        activeServerEnvironmentId={activeServerEnvironmentId}
        activeServerName={activeServerName}
        agentTeamsHint={agentTeamsHint}
        selfUpdate={selfUpdate}
        onRefresh={() => void refreshTargetAgents()}
        onSetEnabled={(agent, enabled) =>
          void enqueueAgentAvailabilityUpdate({
            getSettings: () => useAppStore.getState().settings,
            fallbackSettings: settings,
            updateSettings,
            agentId: agent,
            enabled
          })
        }
        onSaveCommand={saveCommand}
        onSaveArgs={(agent, value) =>
          void updateSettings({ agentDefaultArgs: { ...agentDefaultArgs, [agent]: value } })
        }
        onSaveEnv={(agent, value) =>
          void updateSettings({ agentDefaultEnv: { ...agentDefaultEnv, [agent]: value } })
        }
      />

      <SettingsGroup title={translateLocalExecutionHostLabel()}>
        <AgentRuntimeSetting
          settings={settings}
          updateSettings={updateSettings}
          // Why: this control changes the client-local Windows/WSL runtime even while the
          // Installed list is scoped to an active remote server.
          refresh={refreshLocalAgents}
          wslSupportedPlatform={wslSupportedPlatform}
          wslAvailable={wslAvailable}
          wslDistros={wslDistros}
          wslCapabilitiesLoading={wslCapabilitiesLoading}
        />
        <AgentStatusHooksSetting settings={settings} updateSettings={updateSettings} />
        <AgentCliUpdateCheckSetting settings={settings} />
        <ClaudeSubagentNavigationSetting settings={settings} updateSettings={updateSettings} />
        {!isPairedWebClientWindow() ? (
          <>
            <AgentWorkspaceTrustSetting settings={settings} updateSettings={updateSettings} />
            <CodexTerminalServerIsolationSetting
              settings={settings}
              updateSettings={updateSettings}
            />
          </>
        ) : null}
        <AgentGeneratedTabTitlesSetting settings={settings} updateSettings={updateSettings} />
        {!isPairedWebClientWindow() ? (
          <DeleteAgentHistoryWithWorkspaceSetting
            settings={settings}
            updateSettings={updateSettings}
          />
        ) : null}
        {!isPairedWebClientWindow() ? (
          <AgentAwakeSetting settings={settings} updateSettings={updateSettings} />
        ) : null}
      </SettingsGroup>

      <ClaudeStatusLineItemsSetting settings={settings} updateSettings={updateSettings} />

      {/* Why Panel first: V30 opens the game settings with the Team panel's rows (ORCA-1112). */}
      <KeepControlInPlace className="space-y-10">
        <GamePanelSetting settings={settings} updateSettings={updateSettings} />
        <OrchestratorGameSetting settings={settings} updateSettings={updateSettings} />
      </KeepControlInPlace>

      <AgentCacheTimerSection settings={settings} updateSettings={updateSettings} />

      <PreservedAgentSessionsSection />
    </div>
  )
}

export function AgentStatusHooksSetting({
  settings,
  updateSettings
}: Pick<AgentsPaneProps, 'settings' | 'updateSettings'>): React.JSX.Element {
  const enabled = settings.agentStatusHooksEnabled !== false
  return (
    <SettingsSwitchRow
      label={getAgentStatusHooksTitle()}
      description={getAgentStatusHooksDescription()}
      checked={enabled}
      onChange={() => void updateSettings({ agentStatusHooksEnabled: !enabled })}
      ariaLabel={getAgentStatusHooksTitle()}
    />
  )
}

export function AgentGeneratedTabTitlesSetting({
  settings,
  updateSettings
}: Pick<AgentsPaneProps, 'settings' | 'updateSettings'>): React.JSX.Element {
  const enabled = settings.tabAutoGenerateTitle === true
  return (
    <SettingsSwitchRow
      label={getAgentGeneratedTabTitlesTitle()}
      description={getAgentGeneratedTabTitlesDescription()}
      checked={enabled}
      onChange={() => void updateSettings({ tabAutoGenerateTitle: !enabled })}
      ariaLabel={getAgentGeneratedTabTitlesTitle()}
    />
  )
}
