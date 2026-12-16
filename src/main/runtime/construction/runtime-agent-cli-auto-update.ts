// Ours, after upstream's file of this name: one Claude auto-updater per runtime. Upstream waits for
// its structured-session launch recovery before the first check; this build has none to wait for.

import type { createAgentCliAutoUpdate } from '../../agent-cli-update/agent-cli-auto-update'
import type { AgentCliAutoUpdateState } from '../../../shared/updater/agent-cli-update-mode'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { structuredAgentIdle } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'

type Runner = ReturnType<typeof createAgentCliAutoUpdate>
export type AgentCliAutoUpdateService = {
  dispose: () => void
  ready: Promise<void>
  get: () => Promise<Runner>
  changed?: (state: AgentCliAutoUpdateState) => void
}

/** The settings store as the auto-updater reads and writes it. */
export type AgentCliUpdateSettingsStore = {
  getSettings(): GlobalSettings
  updateSettings(updates: Partial<GlobalSettings>, options?: { notifyListeners?: boolean }): unknown
  flush(): void
}

export type AgentCliAutoUpdateHost = {
  requireStore: () => AgentCliUpdateSettingsStore
  hasLocalAgentPty: (agent: string) => boolean
}

const services = new WeakMap<object, AgentCliAutoUpdateService>()

export function disposeAgentCliAutoUpdate(runtime: object): void {
  services.get(runtime)?.dispose()
}

/** The store with the write upstream's updater makes once its prompt is answered. */
export function agentCliUpdateStoreOf(store: AgentCliUpdateSettingsStore) {
  return {
    getSettings: () => store.getSettings(),
    updateSettingsAndFlush: async (
      updates: Partial<GlobalSettings>,
      options: {
        notifyListeners?: boolean
        shouldUpdate?: (current: GlobalSettings) => boolean
      } = {}
    ) => {
      // Checked and written in one synchronous step, so no other write lands in between.
      if (options.shouldUpdate && !options.shouldUpdate(store.getSettings())) {
        return store.getSettings()
      }
      store.updateSettings(updates, { notifyListeners: options.notifyListeners })
      store.flush()
      return store.getSettings()
    }
  }
}

export function agentCliAutoUpdateFor(
  runtime: object,
  host: AgentCliAutoUpdateHost
): AgentCliAutoUpdateService {
  const existing = services.get(runtime)
  if (existing) {
    return existing
  }
  let disposed = false
  // An open Claude chat or a Claude terminal on this host would run the old copy mid-update.
  const busy = () => !structuredAgentIdle('claude', true) || host.hasLocalAgentPty('claude')
  const load = async () => {
    const { createAgentCliAutoUpdate } =
      await import('../../agent-cli-update/agent-cli-auto-update')
    if (disposed) {
      throw new Error('Agent CLI updater disposed')
    }
    return createAgentCliAutoUpdate(agentCliUpdateStoreOf(host.requireStore()), busy, (state) =>
      service.changed?.(state)
    )
  }
  let runner: Promise<Runner> | undefined
  const service: AgentCliAutoUpdateService = {
    dispose: () => {
      disposed = true
      void runner?.then(
        (value) => value.dispose(),
        () => {}
      )
    },
    ready: Promise.resolve(),
    get: () =>
      disposed ? Promise.reject(new Error('Agent CLI updater disposed')) : (runner ??= load())
  }
  services.set(runtime, service)
  return service
}
