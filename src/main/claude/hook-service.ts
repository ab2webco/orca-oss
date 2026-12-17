import type { SFTPWrapper } from 'ssh2'
import type { AgentHookInstallState, AgentHookInstallStatus } from '../../shared/agent-hook-types'
import {
  buildManagedCommandHook,
  readHooksJson,
  writeHooksJson,
  writeManagedScript
} from '../agent-hooks/installer-utils'
import {
  readHooksJsonRemote,
  writeHooksJsonRemote,
  writeManagedScriptRemote
} from '../agent-hooks/installer-utils-remote'
import { getRemoteLabManagedScriptPath } from '../agent-hooks/lab-hooks-dir'
import { getManagedScript } from './managed-hook-script'
import { refreshManagedScriptIfPresent } from '../agent-hooks/managed-hook-script-refresh'
import { getManagedStatusLineScript } from './statusline-script'
import { installManagedStatusLine, parseVaultConfig } from './hook-service-vault-statusline'
import { seedAutoCompactWindow } from './auto-compact-window-seed'
import * as preCompactGate from './precompact-gate-install'
import { clearStatusLineInstallMarkers } from './statusline-install-marker-cleanup'
import * as agentView from './agent-view/agent-view-hook-service-steps'
import type { ManagedHookWritePolicy } from './managed-hook-placement'
import {
  applyManagedHooks,
  applyManagedStatusLine,
  CLAUDE_HOOK_SETTINGS,
  getManagedScriptFileName,
  getConfigPath,
  getManagedCommand,
  getManagedLifecycleHook,
  getManagedScriptPath,
  getPosixManagedScriptFileName,
  getRemoteConfigPath,
  getRemoteManagedCommand,
  getStatusLineScriptFileName,
  getStatusLineScriptPath,
  hasSameManagedHookInvocation,
  removeManagedHooks,
  removeManagedStatusLine,
  type ClaudeCompatibleHookSettings,
  type ClaudeHookEventSpec
} from './hook-settings'
import {
  detectClaudeCodeVersion,
  resolveLocalEligibleEvents,
  resolveRemoteEligibleEvents
} from './hook-event-versions'

type ClaudeHookServiceOptions = {
  agent: AgentHookInstallStatus['agent']
  displayName: string
  settings: ClaudeCompatibleHookSettings
  // Why: gate injected event keys on the installed Claude Code version so an
  // older client never sees a key it would reject. OpenClaude forks Claude Code
  // with independent versioning, so the changelog floors don't apply — it stays
  // ungated (defaults from `agent`).
  versionGated: boolean
  // Why: injectable so tests can drive the gating without spawning `claude`.
  detectVersion: () => string | null
}

const DEFAULT_CLAUDE_HOOK_SERVICE_OPTIONS: ClaudeHookServiceOptions = {
  agent: 'claude',
  displayName: 'Claude',
  settings: CLAUDE_HOOK_SETTINGS,
  versionGated: true,
  detectVersion: detectClaudeCodeVersion
}

export class ClaudeHookService {
  private readonly options: ClaudeHookServiceOptions
  private localEventsCache: readonly ClaudeHookEventSpec[] | null = null
  private localVersionCache: { version: string | null } | null = null
  private homeManagedHookPolicy: ManagedHookWritePolicy = 'replace'

  constructor(options: Partial<ClaudeHookServiceOptions> = {}) {
    this.options = {
      ...DEFAULT_CLAUDE_HOOK_SERVICE_OPTIONS,
      ...options,
      // Why: OpenClaude versioning is independent of Claude Code; leave it
      // ungated unless the caller opts in explicitly.
      versionGated: options.versionGated ?? (options.agent ?? 'claude') !== 'openclaude'
    }
  }

  // Why: memoize per instance so getStatus() polling doesn't re-spawn `claude`.
  // install() and getStatus() share the list so an older client (which omits
  // gated keys) can't report perpetual "partial".
  private getLocalEligibleEvents(): readonly ClaudeHookEventSpec[] {
    const detectVersion = (): string | null => this.getLocalVersion()
    this.localEventsCache ??= resolveLocalEligibleEvents({ ...this.options, detectVersion })
    return this.localEventsCache
  }

  private getLocalVersion(): string | null {
    this.localVersionCache ??= { version: this.options.detectVersion() }
    return this.localVersionCache.version
  }

  private errorStatus(configPath: string, detail: string): AgentHookInstallStatus {
    return {
      agent: this.options.agent,
      state: 'error',
      configPath,
      managedHooksPresent: false,
      detail
    }
  }

  private parseError(configPath: string, where = ''): AgentHookInstallStatus {
    return this.errorStatus(
      configPath,
      `Could not parse ${where}${this.options.displayName} settings.json`
    )
  }

  getStatus(): AgentHookInstallStatus {
    const configPath = getConfigPath(this.options.settings)
    const scriptPath = getManagedScriptPath(this.options.settings)
    const config = readHooksJson(configPath)
    if (!config) {
      return this.parseError(configPath)
    }

    // Why: report partial registration instead of a false installed state.
    const expectedHook = getManagedLifecycleHook(scriptPath, this.options.settings)
    const missing: string[] = []
    let presentCount = 0
    for (const event of this.getLocalEligibleEvents()) {
      const definitions = Array.isArray(config.hooks?.[event.eventName])
        ? config.hooks![event.eventName]!
        : []
      const hasCommand = definitions.some((definition) =>
        (definition.hooks ?? []).some((hook) => hasSameManagedHookInvocation(hook, expectedHook))
      )
      if (hasCommand) {
        presentCount += 1
      } else {
        missing.push(event.eventName)
      }
    }
    const managedHooksPresent = presentCount > 0
    let state: AgentHookInstallState
    let detail: string | null
    if (missing.length === 0) {
      state = 'installed'
      detail = null
    } else if (presentCount === 0) {
      state = 'not_installed'
      detail = null
    } else {
      state = 'partial'
      detail = `Managed hook missing for events: ${missing.join(', ')}`
    }
    return { agent: this.options.agent, state, configPath, managedHooksPresent, detail }
  }

  async refreshManagedScripts(): Promise<void> {
    await agentView.refreshClaudeAgentViewEverywhere(this.options)
    await refreshManagedScriptIfPresent(
      getManagedScriptPath(this.options.settings),
      getManagedScript('local', { skipWhenDevinImportsClaude: this.options.agent === 'claude' })
    )
    // Why: no agent gate — the statusline script only ever exists for claude, so presence is the gate.
    await refreshManagedScriptIfPresent(
      getStatusLineScriptPath(this.options.settings),
      getManagedStatusLineScript('local')
    )
    await preCompactGate.refreshPreCompactGateScript()
  }

  /** Applies to the shared home settings only; vaults belong to this instance's profile. */
  setHomeManagedHookPolicy(policy: ManagedHookWritePolicy): void {
    this.homeManagedHookPolicy = policy
  }

  install(): AgentHookInstallStatus {
    const configPath = getConfigPath(this.options.settings)
    const scriptPath = getManagedScriptPath(this.options.settings)
    const config = readHooksJson(configPath)
    if (!config) {
      return this.parseError(configPath)
    }

    const hook = getManagedLifecycleHook(scriptPath, this.options.settings)
    let nextConfig = applyManagedHooks(
      config,
      hook,
      getManagedScriptFileName(this.options.settings),
      this.getLocalEligibleEvents(),
      this.homeManagedHookPolicy
    )
    // Why: keep-existing hands back the same object when the installed Orca owns the home (ORCA-1113).
    const keptInstalledEntries = nextConfig === config
    writeManagedScript(
      scriptPath,
      getManagedScript('local', { skipWhenDevinImportsClaude: this.options.agent === 'claude' })
    )
    // Why: the statusline usage feed is Claude-only — OpenClaude data would be misattributed to the Claude provider.
    if (this.options.agent === 'claude') {
      nextConfig = installManagedStatusLine(
        nextConfig,
        this.options.settings,
        this.homeManagedHookPolicy
      )
      if (!keptInstalledEntries) {
        nextConfig = preCompactGate.applyLocalPreCompactGate(nextConfig, this.getLocalVersion())
      }
    }
    writeHooksJson(configPath, nextConfig)
    return this.getStatus()
  }

  // Why: a worktree pinned to a managed account launches Claude with CLAUDE_CONFIG_DIR
  // pointed at that account's isolated vault, so the shared ~/.claude hook + statusLine
  // never apply. Merge the SAME managed instrumentation (script paths, wrapped command,
  // event set) into the vault's settings.json so pinned sessions report status and usage.
  // Given the vault's current settings.json text (or null when absent), returns the text
  // to persist, or null when it is already current or the existing content is unparseable
  // (never clobber unknown vault content — it may hold a custom-endpoint token). The caller
  // owns the mode-600, ownership-checked write.
  ensureInjectedVaultInstrumentation(currentSettingsJson: string | null): string | null {
    const config = parseVaultConfig(currentSettingsJson)
    if (!config) {
      return null
    }
    const scriptPath = getManagedScriptPath(this.options.settings)
    writeManagedScript(
      scriptPath,
      getManagedScript('local', { skipWhenDevinImportsClaude: this.options.agent === 'claude' })
    )
    let nextConfig = applyManagedHooks(
      config,
      getManagedLifecycleHook(scriptPath, this.options.settings),
      getManagedScriptFileName(this.options.settings)
    )
    // Why: the statusline usage feed is Claude-only — OpenClaude data would be misattributed.
    if (this.options.agent === 'claude') {
      nextConfig = preCompactGate.applyLocalPreCompactGate(seedAutoCompactWindow(nextConfig))
      const statusLineScriptPath = getStatusLineScriptPath(this.options.settings)
      writeManagedScript(statusLineScriptPath, getManagedStatusLineScript('local'))
      nextConfig = applyManagedStatusLine(
        nextConfig,
        getManagedCommand(statusLineScriptPath),
        getStatusLineScriptFileName(this.options.settings)
      )
    }
    // Why: skip the write when merging changed nothing, so a stable vault settings.json is
    // never needlessly rewritten and its existing formatting/key order stays intact.
    if (JSON.stringify(nextConfig) === JSON.stringify(config)) {
      return null
    }
    return `${JSON.stringify(nextConfig, null, 2)}\n`
  }

  // Why a dedicated refresh: the Settings toggle must reach the installed script immediately —
  // every pinned vault points at this one shared file, so waiting for the next install() means
  // waiting for an app relaunch. Rewriting only the script never touches settings.json, so a
  // user who deleted the managed statusLine entry stays opted out.
  refreshManagedStatusLineScript(): void {
    if (this.options.agent !== 'claude') {
      return
    }
    writeManagedScript(
      getStatusLineScriptPath(this.options.settings),
      getManagedStatusLineScript('local')
    )
  }

  // Why: install the Claude hook on the remote box (via SFTP); POSIX-only by design (Windows-remote deferred).
  async installRemote(
    sftp: SFTPWrapper,
    remoteHome: string,
    claudeVersion: string | null = null
  ): Promise<AgentHookInstallStatus> {
    // Why: remote Windows is unsupported; local process.platform cannot identify the remote OS.
    const remoteConfigPath = getRemoteConfigPath(remoteHome, this.options.settings)
    const remoteScriptFileName = getPosixManagedScriptFileName(this.options.settings)
    const remoteScriptPath = getRemoteLabManagedScriptPath(remoteHome, remoteScriptFileName)
    // Why: surface fallible SFTP installs as structured errors.
    try {
      const config = await readHooksJsonRemote(sftp, remoteConfigPath)
      if (!config) {
        return this.parseError(remoteConfigPath, 'remote ')
      }

      // Why: settings resolve HOME at runtime while SFTP still targets the discovered remote home.
      // Why: the relay probes the remote's Claude version; when unknown, inject only the always-safe
      // base events, since an older remote client would reject the whole settings.json on a gated key.
      const hook = buildManagedCommandHook(getRemoteManagedCommand(remoteScriptPath))
      let nextConfig = applyManagedHooks(
        config,
        hook,
        remoteScriptFileName,
        resolveRemoteEligibleEvents(this.options.versionGated, claudeVersion)
      )
      if (this.options.agent === 'claude') {
        nextConfig = await preCompactGate.applyRemotePreCompactGate(
          sftp,
          remoteHome,
          nextConfig,
          claudeVersion
        )
      }

      // Why: write scripts before settings to avoid settings pointing to missing scripts.
      // Why: SSH scripts always use POSIX .sh paths, regardless of the local OS.
      await writeManagedScriptRemote(
        sftp,
        remoteScriptPath,
        getManagedScript('posix', { skipWhenDevinImportsClaude: this.options.agent === 'claude' })
      )
      // Why: no statusline install here — this path serves SSH remotes and WSL guests, whose relay hook
      // listener doesn't route /statusline/claude, and an SSH box's Claude login can be a different
      // account than the locally selected one, so its usage must not feed the local bar (live feed is host-local only).
      await writeHooksJsonRemote(sftp, remoteConfigPath, nextConfig)
      await agentView.retireRemoteClaudeAgentView(this.options, sftp, remoteConfigPath)

      return {
        agent: this.options.agent,
        state: 'installed',
        configPath: remoteConfigPath,
        managedHooksPresent: true,
        detail: null
      }
    } catch (err) {
      return this.errorStatus(remoteConfigPath, err instanceof Error ? err.message : String(err))
    }
  }

  remove(): AgentHookInstallStatus {
    const configPath = getConfigPath(this.options.settings)
    const config = readHooksJson(configPath)
    if (!config) {
      return this.parseError(configPath)
    }
    const { config: hooksRemoved, changed: hooksChanged } = removeManagedHooks(
      config,
      getManagedScriptFileName(this.options.settings)
    )
    const { config: lineRemoved, changed: statusLineChanged } = removeManagedStatusLine(
      hooksRemoved,
      getStatusLineScriptFileName(this.options.settings)
    )
    agentView.removeClaudeAgentViewEverywhere(this.options)
    const { config: nextConfig, changed: gateChanged } =
      preCompactGate.removePreCompactGate(lineRemoved)
    if (hooksChanged || statusLineChanged || gateChanged) {
      writeHooksJson(configPath, nextConfig)
    }
    if (this.options.agent === 'claude') {
      clearStatusLineInstallMarkers(this.options.settings)
    }
    return this.getStatus()
  }
}

export const claudeHookService = new ClaudeHookService()
