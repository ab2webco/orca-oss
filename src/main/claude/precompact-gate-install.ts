import type { SFTPWrapper } from 'ssh2'
import {
  buildManagedCommandHook,
  writeManagedScript,
  type HookCommandConfig,
  type HooksConfig
} from '../agent-hooks/installer-utils'
import { writeManagedScriptRemote } from '../agent-hooks/installer-utils-remote'
import {
  getLabManagedScriptPath,
  getRemoteLabManagedScriptPath
} from '../agent-hooks/lab-hooks-dir'
import { refreshManagedScriptIfPresent } from '../agent-hooks/managed-hook-script-refresh'
import { createManagedCommandMatcher } from '../agent-hooks/managed-hook-command-recognition'
import {
  applyManagedHooks,
  getManagedLifecycleHook,
  getRemoteManagedCommand,
  removeManagedHooks,
  type ClaudeHookEventSpec
} from './hook-settings'
import { selectClaudeEventsForVersion } from './hook-event-versions'
import { getPreCompactGateScript } from './precompact-gate-script'

const GATE_BASE_NAME = 'claude-precompact-gate'
const POSIX_GATE_FILE_NAME = `${GATE_BASE_NAME}.sh`
// Why: past this Claude Code's own timeout allows the compaction, the fail-open side.
const GATE_TIMEOUT_SECONDS = 5

// Why matcher `auto`: a /compact the person types is never held. 2.1.101 is the floor that
// ignores an unknown key, so a client that predates PreCompact keeps its settings.
export const PRECOMPACT_GATE_EVENT: ClaudeHookEventSpec = {
  eventName: 'PreCompact',
  minVersion: '2.1.101',
  definition: { matcher: 'auto', hooks: [] }
}

function localGateFileName(): string {
  return process.platform === 'win32' ? `${GATE_BASE_NAME}.cmd` : POSIX_GATE_FILE_NAME
}

/** The local gate entry; `version` undefined means ungated (a vault, like its other hooks). */
export function applyLocalPreCompactGate(
  config: HooksConfig,
  version?: string | null
): HooksConfig {
  const scriptPath = getLabManagedScriptPath(localGateFileName())
  writeManagedScript(scriptPath, getPreCompactGateScript('local'))
  const events =
    version === undefined
      ? [PRECOMPACT_GATE_EVENT]
      : selectClaudeEventsForVersion(version, [PRECOMPACT_GATE_EVENT])
  const hook = { ...getManagedLifecycleHook(scriptPath), timeout: GATE_TIMEOUT_SECONDS }
  return applyManagedHooks(config, hook, localGateFileName(), events)
}

/** Writes the POSIX gate on an SSH or WSL host; a null version (unprobed) skips it. */
export async function applyRemotePreCompactGate(
  sftp: SFTPWrapper,
  remoteHome: string,
  config: HooksConfig,
  version: string | null
): Promise<HooksConfig> {
  const events = selectClaudeEventsForVersion(version, [PRECOMPACT_GATE_EVENT])
  if (events.length === 0) {
    return config
  }
  const scriptPath = getRemoteLabManagedScriptPath(remoteHome, POSIX_GATE_FILE_NAME)
  await writeManagedScriptRemote(sftp, scriptPath, getPreCompactGateScript('posix'))
  return applyManagedHooks(config, posixGateHook(), POSIX_GATE_FILE_NAME, events)
}

/**
 * The gate entry for a vault whose Claude runs in a WSL guest (ORCA-1595). The entry resolves
 * `$HOME` in the guest, where the relay's install writes the script; while it is missing the
 * entry drains stdin and allows. Ungated, like the local vault's own entries.
 */
export function applyGuestPreCompactGate(config: HooksConfig): HooksConfig {
  return applyManagedHooks(config, posixGateHook(), POSIX_GATE_FILE_NAME, [PRECOMPACT_GATE_EVENT])
}

/** True when Orca's gate is among the config's PreCompact entries. */
export function hasPreCompactGate(config: HooksConfig): boolean {
  const isGate = createManagedCommandMatcher(POSIX_GATE_FILE_NAME)
  const definitions = config.hooks?.[PRECOMPACT_GATE_EVENT.eventName]
  return (
    Array.isArray(definitions) &&
    definitions.some((definition) => definition?.hooks?.some((hook) => isGate(hook?.command)))
  )
}

function posixGateHook(): HookCommandConfig {
  return buildManagedCommandHook(
    getRemoteManagedCommand(POSIX_GATE_FILE_NAME),
    GATE_TIMEOUT_SECONDS
  )
}

export function removePreCompactGate(config: HooksConfig): {
  config: HooksConfig
  changed: boolean
} {
  return removeManagedHooks(config, localGateFileName())
}

export async function refreshPreCompactGateScript(): Promise<void> {
  await refreshManagedScriptIfPresent(
    getLabManagedScriptPath(localGateFileName()),
    getPreCompactGateScript('local')
  )
}
