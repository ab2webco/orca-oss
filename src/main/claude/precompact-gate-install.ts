import type { SFTPWrapper } from 'ssh2'
import {
  buildManagedCommandHook,
  getSharedManagedScriptPath,
  writeManagedScript,
  type HooksConfig
} from '../agent-hooks/installer-utils'
import { writeManagedScriptRemote } from '../agent-hooks/installer-utils-remote'
import { refreshManagedScriptIfPresent } from '../agent-hooks/managed-hook-script-refresh'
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
  const scriptPath = getSharedManagedScriptPath(localGateFileName())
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
  const scriptPath = `${remoteHome.replace(/\/$/, '')}/.orca/agent-hooks/${POSIX_GATE_FILE_NAME}`
  await writeManagedScriptRemote(sftp, scriptPath, getPreCompactGateScript('posix'))
  const hook = buildManagedCommandHook(getRemoteManagedCommand(scriptPath), GATE_TIMEOUT_SECONDS)
  return applyManagedHooks(config, hook, POSIX_GATE_FILE_NAME, events)
}

export function removePreCompactGate(config: HooksConfig): {
  config: HooksConfig
  changed: boolean
} {
  return removeManagedHooks(config, localGateFileName())
}

export async function refreshPreCompactGateScript(): Promise<void> {
  await refreshManagedScriptIfPresent(
    getSharedManagedScriptPath(localGateFileName()),
    getPreCompactGateScript('local')
  )
}
