import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import * as settingsUpdate from './settings-update-shape'
import { toast } from 'sonner'
import {
  clearRuntimeCompatibilityCache,
  markRuntimeEnvironmentCompatible,
  unwrapRuntimeRpcResult
} from '@/runtime/runtime-rpc-client'
import { assertRuntimeStatusCompatible } from '@/runtime/runtime-protocol-compat'
import type { RuntimeStatus } from '../../../../shared/runtime-types'
import { normalizeTerminalQuickCommands } from '../../../../shared/terminal-quick-commands'
import { normalizeTerminalCustomThemes } from '../../../../shared/terminal-custom-themes'
import { normalizeTaskProviderSettings } from '../../../../shared/task-providers'
import { normalizeOpenInApplications } from '../../../../shared/open-in-applications'
import { createSettingsSearchState, type SettingsSearchState } from './settings-search-state'
import { isRuntimeCatalogListingStale } from './runtime-status-hydration'
import { sanitizeDisabledTuiAgentsUpdate } from '../../../../shared/disabled-tui-agents-update'
import {
  normalizeTuiAgentArgsRecord,
  normalizeTuiAgentEnvRecord
} from '../../../../shared/tui-agent-launch-defaults'
import { bumpProviderRuntimeSessionGeneration } from '@/lib/provider-runtime-context'
import { normalizeUiLanguage } from '../../../../shared/ui-language'
import { normalizeDesktopTerminalScrollbackRows } from '../../../../shared/terminal-scrollback-policy'
import { translate } from '@/i18n/i18n'
import {
  normalizeMobilePairingCustomAddress,
  normalizeMobilePairingCustomAddresses
} from '../../../../shared/mobile-pairing-custom-address'
import {
  hydrateOwnerWorktreeVisibilityDefaults,
  type WorktreeVisibilityDefaultsByHost
} from './worktree-visibility-owner-settings'
import * as ownerHydration from './settings-owner-hydration-publication'
import { persistVisibilityAwareSettings } from './worktree-visibility-settings-write'
import { getSettingsFocusedExecutionHostId } from '../../../../shared/execution-host'

export type SettingsSlice = SettingsSearchState & {
  settings: GlobalSettings | null
  worktreeVisibilityDefaultsByHost: WorktreeVisibilityDefaultsByHost
  worktreeVisibilityDefaultsSupportedRuntimeEnvironmentId: string | null
  worktreeVisibilitySourceDefaultsSupportedRuntimeEnvironmentId: string | null
  fetchSettings: (options?: ownerHydration.FetchSettingsOptions) => Promise<void>
  awaitOwnerWorktreeVisibilityDefaultsHydration: () => Promise<void>
  updateSettings: (updates: settingsUpdate.GlobalSettingsUpdate) => Promise<void>
  /** Remembers the Orca repo a Plane project was launched into so the composer pre-selects it next time; no-op when the link is unchanged. */
  setPlaneProjectRepoLink: (planeProjectId: string, repoId: string) => void
  updateSettingsOrThrow: (updates: settingsUpdate.GlobalSettingsUpdate) => Promise<void>
  setActiveRuntimeEnvironmentPreference: (environmentId: string | null) => Promise<boolean>
}

function normalizeRuntimeEnvironmentId(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

function createOpenInApplicationId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `open-in-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  )
}

function normalizeSettingsUpdates(
  updates: Partial<GlobalSettings>,
  currentSettings: GlobalSettings | null
): Partial<GlobalSettings> {
  const { terminalScrollbackBytes: _legacyScrollbackBytes, ...sanitizedUpdates } =
    updates as settingsUpdate.LegacyTerminalScrollbackSettingsUpdate
  void _legacyScrollbackBytes
  if ('terminalQuickCommands' in updates) {
    sanitizedUpdates.terminalQuickCommands = normalizeTerminalQuickCommands(
      updates.terminalQuickCommands
    )
  }
  if ('terminalCustomThemes' in updates) {
    sanitizedUpdates.terminalCustomThemes = normalizeTerminalCustomThemes(
      updates.terminalCustomThemes
    )
  }
  if ('visibleTaskProviders' in updates || 'defaultTaskSource' in updates) {
    const taskProviderSettings = normalizeTaskProviderSettings({
      visibleTaskProviders:
        'visibleTaskProviders' in updates
          ? updates.visibleTaskProviders
          : currentSettings?.visibleTaskProviders,
      defaultTaskSource:
        'defaultTaskSource' in updates
          ? updates.defaultTaskSource
          : currentSettings?.defaultTaskSource
    })
    sanitizedUpdates.defaultTaskSource = taskProviderSettings.defaultTaskSource
    sanitizedUpdates.visibleTaskProviders = taskProviderSettings.visibleTaskProviders
  }
  if ('openInApplications' in updates) {
    sanitizedUpdates.openInApplications = normalizeOpenInApplications(updates.openInApplications, {
      createId: createOpenInApplicationId
    })
  }
  if ('disabledTuiAgents' in updates) {
    Object.assign(
      sanitizedUpdates,
      sanitizeDisabledTuiAgentsUpdate(updates.disabledTuiAgents, currentSettings)
    )
  }
  if ('agentDefaultArgs' in updates) {
    sanitizedUpdates.agentDefaultArgs = normalizeTuiAgentArgsRecord(updates.agentDefaultArgs)
    sanitizedUpdates.agentYoloDefaultsMigrated = true
  }
  if ('agentDefaultEnv' in updates) {
    sanitizedUpdates.agentDefaultEnv = normalizeTuiAgentEnvRecord(updates.agentDefaultEnv)
    sanitizedUpdates.agentYoloDefaultsMigrated = true
  }
  if ('uiLanguage' in updates) {
    sanitizedUpdates.uiLanguage = normalizeUiLanguage(updates.uiLanguage)
  }
  if ('terminalScrollbackRows' in updates) {
    sanitizedUpdates.terminalScrollbackRows = normalizeDesktopTerminalScrollbackRows(
      updates.terminalScrollbackRows
    )
  }
  if ('mobilePairingCustomAddress' in updates) {
    sanitizedUpdates.mobilePairingCustomAddress = normalizeMobilePairingCustomAddress(
      updates.mobilePairingCustomAddress
    )
  }
  if ('mobilePairingCustomAddresses' in updates) {
    sanitizedUpdates.mobilePairingCustomAddresses = normalizeMobilePairingCustomAddresses(
      updates.mobilePairingCustomAddresses
    )
  }
  return sanitizedUpdates
}

async function persistSettingsUpdates(
  set: ownerHydration.SettingsStateSetter,
  updates: Partial<GlobalSettings>,
  currentSettings: GlobalSettings | null,
  supportedRuntimeEnvironmentId: string | null,
  sourceDefaultsSupportedRuntimeEnvironmentId: string | null,
  shouldPublish: () => boolean
): Promise<void> {
  const normalizedUpdates = normalizeSettingsUpdates(updates, currentSettings)
  await persistVisibilityAwareSettings({
    normalizedUpdates,
    currentSettings,
    supportedRuntimeEnvironmentId,
    sourceDefaultsSupportedRuntimeEnvironmentId,
    shouldPublish,
    set
  })
}

/** Every known host has a recorded status entry, and no entry survives for a host that is gone. */
function hasCompleteRuntimeStatusCoverage(
  runtimeEnvironments: AppState['runtimeEnvironments'],
  runtimeStatusByEnvironmentId: AppState['runtimeStatusByEnvironmentId']
): boolean {
  return (
    new Set(runtimeEnvironments.map(({ id }) => id)).size === runtimeStatusByEnvironmentId.size &&
    runtimeEnvironments.every(({ id }) => runtimeStatusByEnvironmentId.has(id))
  )
}

async function verifyRuntimeEnvironmentReachable(environmentId: string | null): Promise<void> {
  if (!environmentId) {
    return
  }
  const response = await window.api.runtimeEnvironments.getStatus({
    selector: environmentId,
    timeoutMs: 15_000
  })
  const status = unwrapRuntimeRpcResult<RuntimeStatus>(response)
  assertRuntimeStatusCompatible(status)
  // Why: the switch probe already proved compatibility; avoid immediately
  // re-probing through the heavier generic runtime RPC path during hydration.
  markRuntimeEnvironmentCompatible(environmentId)
}

export const createSettingsSlice: StateCreator<AppState, [], [], SettingsSlice> = (set, get) => ({
  settings: null,
  worktreeVisibilityDefaultsByHost: {},
  worktreeVisibilityDefaultsSupportedRuntimeEnvironmentId: null,
  worktreeVisibilitySourceDefaultsSupportedRuntimeEnvironmentId: null,
  ...createSettingsSearchState((state) => set(state)),

  fetchSettings: async (options) => {
    await ownerHydration.fetchSettingsWithOwnerHydration({ options, set, get })
    const { runtimeEnvironmentCatalogHydrated, runtimeEnvironments, runtimeStatusByEnvironmentId } =
      get()
    // Why: settings refreshes are frequent, but only incomplete host coverage needs
    // the all-host boot probe. A recorded null still means the host was checked.
    if (
      !runtimeEnvironmentCatalogHydrated ||
      !hasCompleteRuntimeStatusCoverage(runtimeEnvironments, runtimeStatusByEnvironmentId) ||
      // Why: coverage is blind to catalog edits from another client or the orca CLI.
      isRuntimeCatalogListingStale()
    ) {
      void get().hydrateRuntimeEnvironmentStatuses()
    }
  },

  awaitOwnerWorktreeVisibilityDefaultsHydration: () =>
    ownerHydration.awaitOwnerWorktreeVisibilityDefaultsHydration(get),

  updateSettings: async (rawUpdates) => {
    const updates = settingsUpdate.toOwnSettingsUpdate(rawUpdates)
    const shouldPublish = ownerHydration.createSettingsPublicationFence(
      'activeRuntimeEnvironmentId' in updates || 'worktreeVisibilityDefaults' in updates
    )
    const visibilityOwnerHostId = getSettingsFocusedExecutionHostId(get().settings)
    try {
      await persistSettingsUpdates(
        set,
        updates,
        get().settings,
        get().worktreeVisibilityDefaultsSupportedRuntimeEnvironmentId,
        get().worktreeVisibilitySourceDefaultsSupportedRuntimeEnvironmentId,
        shouldPublish
      )
      if ('worktreeVisibilityDefaults' in updates) {
        await get().fetchAllWorktrees({ visibilityOwnerHostId })
      }
    } catch (err) {
      console.error('Failed to update settings:', err)
    }
  },

  setPlaneProjectRepoLink: (planeProjectId, repoId) => {
    if (!planeProjectId || !repoId) {
      return
    }
    const current = get().settings?.planeProjectRepoLinks ?? {}
    if (current[planeProjectId] === repoId) {
      return
    }
    const next = { ...current, [planeProjectId]: repoId }
    void get().updateSettings({ planeProjectRepoLinks: next })
  },
  updateSettingsOrThrow: async (rawUpdates) => {
    const updates = settingsUpdate.toOwnSettingsUpdate(rawUpdates)
    const shouldPublish = ownerHydration.createSettingsPublicationFence(
      'activeRuntimeEnvironmentId' in updates || 'worktreeVisibilityDefaults' in updates
    )
    const visibilityOwnerHostId = getSettingsFocusedExecutionHostId(get().settings)
    await persistSettingsUpdates(
      set,
      updates,
      get().settings,
      get().worktreeVisibilityDefaultsSupportedRuntimeEnvironmentId,
      get().worktreeVisibilitySourceDefaultsSupportedRuntimeEnvironmentId,
      shouldPublish
    )
    if ('worktreeVisibilityDefaults' in updates) {
      await get().fetchAllWorktrees({ visibilityOwnerHostId })
    }
  },

  setActiveRuntimeEnvironmentPreference: async (environmentId) => {
    const nextId = normalizeRuntimeEnvironmentId(environmentId)
    const previousId = normalizeRuntimeEnvironmentId(get().settings?.activeRuntimeEnvironmentId)
    if (previousId === nextId) {
      return true
    }
    const shouldPublish = ownerHydration.createSettingsPublicationFence(true)
    try {
      clearRuntimeCompatibilityCache(nextId)
      await verifyRuntimeEnvironmentReachable(nextId)
      if (!shouldPublish()) {
        return true
      }
      const nextSettings = await window.api.settings.setActiveRuntimeEnvironmentPreference({
        environmentId: nextId
      })
      bumpProviderRuntimeSessionGeneration()
      // Why: this is a focus change, so keep other host state while hydrating only the new owner's default.
      const focusedSettings =
        (nextSettings as GlobalSettings | undefined) ??
        (get().settings ? { ...get().settings!, activeRuntimeEnvironmentId: nextId } : null)
      if (focusedSettings) {
        const hydrated = await hydrateOwnerWorktreeVisibilityDefaults(
          focusedSettings,
          get().worktreeVisibilityDefaultsByHost
        )
        if (!shouldPublish()) {
          return true
        }
        set((state) => ({
          settings: hydrated.settings,
          worktreeVisibilityDefaultsByHost: {
            ...state.worktreeVisibilityDefaultsByHost,
            ...hydrated.defaultsByHost
          },
          worktreeVisibilityDefaultsSupportedRuntimeEnvironmentId:
            hydrated.supportedRuntimeEnvironmentId,
          worktreeVisibilitySourceDefaultsSupportedRuntimeEnvironmentId:
            hydrated.sourceDefaultsSupportedRuntimeEnvironmentId
        }))
      } else {
        set({ settings: null })
      }
      // Why: hydration is host-merged by downstream slices. Switching focus
      // should add/update the selected host without discarding other hosts.
      await get().fetchRepos()
      // Why: sin estas dos, cambiar de Active Server nunca traia los project
      // groups ni los folder workspaces del host nuevo — el sidebar se quedaba
      // mostrando solo los del host anterior y parecia que el servidor no tenia
      // nada (ORCA-467). El merge es por host, asi que esto suma, no reemplaza.
      await get().fetchProjectGroups()
      await get().fetchFolderWorkspaces()
      await get().fetchAllWorktrees()
      await get().fetchWorktreeLineage()
      await get().fetchBrowserSessionProfiles()
      return true
    } catch (err) {
      console.error('Failed to switch runtime environment:', err)
      toast.error(translate('auto.store.slices.settings.e12dab333b', 'Failed to switch servers'), {
        description: err instanceof Error ? err.message : String(err)
      })
      return false
    }
  }
})
