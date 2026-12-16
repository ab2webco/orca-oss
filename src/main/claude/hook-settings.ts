import { homedir } from 'node:os'
import { basename, extname, join, win32 } from 'node:path'
import {
  buildManagedCommandHook,
  createManagedCommandMatcher,
  getSharedManagedScriptPath,
  isPlainObject,
  MANAGED_HOOK_TIMEOUT_SECONDS,
  removeManagedCommands,
  type HookCommandConfig,
  type HookDefinition,
  type HooksConfig
} from '../agent-hooks/installer-utils'
import { wrapRuntimeHomeHookCommand } from '../agent-hooks/runtime-home-hook-command'
import { getLabManagedScriptPath, LAB_HOOKS_DIR_NAME } from '../agent-hooks/lab-hooks-dir'
import {
  hasAnyManagedHook,
  holdsIdenticalManagedEntry,
  type ManagedHookWritePolicy
} from './managed-hook-placement'

export type ClaudeCompatibleHookSettings = {
  configDirName: '.claude' | '.openclaude'
  scriptBaseName: 'claude-hook' | 'openclaude-hook'
  supportsExecHookArgs: boolean
}

export const CLAUDE_HOOK_SETTINGS: ClaudeCompatibleHookSettings = {
  configDirName: '.claude',
  scriptBaseName: 'claude-hook',
  supportsExecHookArgs: true
}

export const OPENCLAUDE_HOOK_SETTINGS: ClaudeCompatibleHookSettings = {
  configDirName: '.openclaude',
  scriptBaseName: 'openclaude-hook',
  supportsExecHookArgs: false
}

export type ClaudeHookEventSpec = {
  eventName: string
  // Minimum Claude Code version that recognizes this hook event. Claude Code
  // < 2.1.101 validates the hooks object against a strict enum and rejects the
  // ENTIRE settings.json on an unknown key, so injecting a newer event wipes the
  // user's theme/permissions/MCP config. Callers gate injection on this floor;
  // see hook-event-versions.ts. Versions taken from the Claude Code CHANGELOG.
  minVersion: string
  definition: HookDefinition
}

// Why: version-gated at install time (hook-event-versions.ts) — the 1.0.x base
// events are effectively always-on, but the minVersion is annotated for every
// entry so the floor for each key is self-documenting.
export const CLAUDE_EVENTS: readonly ClaudeHookEventSpec[] = [
  {
    eventName: 'UserPromptSubmit',
    minVersion: '1.0.54',
    definition: { hooks: [{ type: 'command', command: '' }] }
  },
  {
    eventName: 'Stop',
    minVersion: '1.0.38',
    definition: { hooks: [{ type: 'command', command: '' }] }
  },
  // Why: OpenClaude skips normal Stop hooks after API/model errors and emits
  // StopFailure instead; without this hook Orca leaves the turn spinning.
  {
    eventName: 'StopFailure',
    minVersion: '2.1.78',
    definition: { hooks: [{ type: 'command', command: '' }] }
  },
  // Why: subagent/teammate lifecycle feeds the sidebar's child rows and keeps
  // a pane 'working' while background children outlive the lead's turn.
  // TeammateIdle parks turn-based teammates without trusting their permanently
  // "running" background_tasks entry to gate the pane.
  {
    eventName: 'SubagentStart',
    minVersion: '2.0.43',
    definition: { hooks: [{ type: 'command', command: '' }] }
  },
  {
    eventName: 'SubagentStop',
    minVersion: '1.0.41',
    definition: { hooks: [{ type: 'command', command: '' }] }
  },
  {
    eventName: 'TeammateIdle',
    minVersion: '2.1.33',
    definition: { hooks: [{ type: 'command', command: '' }] }
  },
  // Why: PreToolUse gives the dashboard a live readout of the in-flight tool
  // (name + input preview) before it completes.
  {
    eventName: 'PreToolUse',
    minVersion: '1.0.38',
    definition: { matcher: '*', hooks: [{ type: 'command', command: '' }] }
  },
  {
    eventName: 'PostToolUse',
    minVersion: '1.0.38',
    definition: { matcher: '*', hooks: [{ type: 'command', command: '' }] }
  },
  // Why: 2.1.119 is a conservative floor — PostToolUseFailure has no explicit
  // "Added" changelog entry; its first changelog mention is 2.1.119.
  {
    eventName: 'PostToolUseFailure',
    minVersion: '2.1.119',
    definition: { matcher: '*', hooks: [{ type: 'command', command: '' }] }
  },
  {
    eventName: 'PermissionRequest',
    minVersion: '2.0.45',
    definition: { matcher: '*', hooks: [{ type: 'command', command: '' }] }
  },
  // Why: every other event needs a turn to happen first, so a Claude that just
  // resumed and is waiting for input reports nothing at all — which is what left
  // the account switch unable to verify its own relaunch (ORCA-168). The matcher
  // is pinned to the process-start sources: `clear`/`compact` fire mid-session
  // and would replace a live turn row with a resume-identity placeholder.
  {
    eventName: 'SessionStart',
    minVersion: '1.0.66',
    definition: { matcher: 'startup|resume', hooks: [{ type: 'command', command: '' }] }
  },
  // Why: counts a lead's compactions on its host (ORCA-1338); a mod's session.compact can be skipped by
  // another plugin. 2.1.101 is the floor that ignores unknown keys, so an older client keeps its settings.
  {
    eventName: 'PostCompact',
    minVersion: '2.1.101',
    definition: { hooks: [{ type: 'command', command: '' }] }
  }
]

export function getConfigPath(settings = CLAUDE_HOOK_SETTINGS, configDir?: string): string {
  return join(configDir ?? join(homedir(), settings.configDirName), 'settings.json')
}

export function getStatusLineScriptBaseName(settings = CLAUDE_HOOK_SETTINGS): string {
  return settings.scriptBaseName.replace(/-hook$/, '-statusline')
}

export function getStatusLineScriptFileName(settings = CLAUDE_HOOK_SETTINGS): string {
  return process.platform === 'win32'
    ? `${getStatusLineScriptBaseName(settings)}.cmd`
    : getPosixStatusLineScriptFileName(settings)
}

export function getPosixStatusLineScriptFileName(settings = CLAUDE_HOOK_SETTINGS): string {
  return `${getStatusLineScriptBaseName(settings)}.sh`
}

export function getStatusLineScriptPath(settings = CLAUDE_HOOK_SETTINGS): string {
  return getLabManagedScriptPath(getStatusLineScriptFileName(settings))
}

export function getManagedScriptFileName(settings = CLAUDE_HOOK_SETTINGS): string {
  return process.platform === 'win32'
    ? `${settings.scriptBaseName}.cmd`
    : getPosixManagedScriptFileName(settings)
}

export function getPosixManagedScriptFileName(settings = CLAUDE_HOOK_SETTINGS): string {
  return `${settings.scriptBaseName}.sh`
}

export function getManagedScriptPath(settings = CLAUDE_HOOK_SETTINGS): string {
  return getLabManagedScriptPath(getManagedScriptFileName(settings))
}

export function getRemoteConfigPath(remoteHome: string, settings = CLAUDE_HOOK_SETTINGS): string {
  return `${remoteHome.replace(/\/$/, '')}/${settings.configDirName}/settings.json`
}

export function getManagedCommand(scriptPath: string): string {
  const scriptFileName = basename(scriptPath)
  const extension = extname(scriptFileName)
  return wrapRuntimeHomeHookCommand(
    extension ? scriptFileName.slice(0, -extension.length) : scriptFileName,
    LAB_HOOKS_DIR_NAME
  )
}

export function getManagedLifecycleHook(
  scriptPath: string,
  settings = CLAUDE_HOOK_SETTINGS
): HookCommandConfig {
  if (process.platform !== 'win32' || !settings.supportsExecHookArgs) {
    return buildManagedCommandHook(getManagedCommand(scriptPath))
  }
  return getWindowsManagedLifecycleHook(scriptPath)
}

export function getWindowsManagedLifecycleHook(scriptPath: string): HookCommandConfig {
  const system32 = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
  const runtimeScriptPath = win32.join(
    '%USERPROFILE%',
    '.orca',
    LAB_HOOKS_DIR_NAME,
    win32.basename(scriptPath)
  )
  // Why: Claude's Windows shell form opens Git Bash consoles; exec form hosts the client in a windowless console.
  return {
    type: 'command',
    command: win32.join(system32, 'conhost.exe'),
    args: ['--headless', win32.join(system32, 'cmd.exe'), '/d', '/c', runtimeScriptPath],
    timeout: MANAGED_HOOK_TIMEOUT_SECONDS
  }
}

export function hasSameManagedHookInvocation(
  actual: HookCommandConfig,
  expected: HookCommandConfig
): boolean {
  return (
    actual.command === expected.command &&
    JSON.stringify(actual.args ?? []) === JSON.stringify(expected.args ?? [])
  )
}

export function getRemoteManagedCommand(scriptPath: string): string {
  return getManagedCommand(scriptPath)
}

export function applyManagedHooks(
  config: HooksConfig,
  hook: HookCommandConfig,
  scriptFileName = getManagedScriptFileName(),
  // Why: callers pass a version-gated subset so an older Claude Code client
  // never receives an event key it would reject; defaults to the full set.
  events: readonly ClaudeHookEventSpec[] = CLAUDE_EVENTS,
  policy: ManagedHookWritePolicy = 'replace'
): HooksConfig {
  const nextHooks = { ...config.hooks }
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  if (policy === 'keep-existing' && hasAnyManagedHook(config, isManagedCommand)) {
    return config
  }

  for (const event of events) {
    const current = Array.isArray(nextHooks[event.eventName]) ? nextHooks[event.eventName] : []
    const definition: HookDefinition = {
      ...event.definition,
      hooks: [hook]
    }
    // Why: moving an unchanged entry to the end rewrote the file on every start once a plugin
    // appended a hook after it.
    if (holdsIdenticalManagedEntry(current, definition, isManagedCommand)) {
      continue
    }
    const cleaned = removeManagedCommands(current, isManagedCommand)
    nextHooks[event.eventName] = [...cleaned, definition]
  }

  return { ...config, hooks: nextHooks }
}

export type StatusLineSlotState = 'managed' | 'user' | 'empty'

// Why: install policy needs "user owns the slot" vs "slot is empty" vs "ours" — an empty slot
// after a prior install means the user deleted the managed entry, which install must respect.
export function getStatusLineSlotState(
  config: HooksConfig,
  scriptFileName = getStatusLineScriptFileName()
): StatusLineSlotState {
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  const current = config.statusLine
  const currentCommand =
    isPlainObject(current) && typeof current.command === 'string' ? current.command : null
  if (!currentCommand) {
    return 'empty'
  }
  return isManagedCommand(currentCommand) ? 'managed' : 'user'
}

// Why: records that the managed statusline was installed once, so a later empty slot reads as user opt-out.
export function getStatusLineInstallMarkerPath(settings = CLAUDE_HOOK_SETTINGS): string {
  return getLabManagedScriptPath(`${getStatusLineScriptBaseName(settings)}.installed`)
}

// Why: the marker lived in ~/.orca/agent-hooks before Lab's scripts moved (ORCA-1733); reading it
// keeps an opt-out made there, and clearing it lets an uninstall reset that opt-out too.
export function getStatusLineInstallMarkerPaths(settings = CLAUDE_HOOK_SETTINGS): string[] {
  return [
    getStatusLineInstallMarkerPath(settings),
    getSharedManagedScriptPath(`${getStatusLineScriptBaseName(settings)}.installed`)
  ]
}

// Why: statusLine is a single settings slot, not a hooks array — never overwrite a
// user-owned status line; the usage feed then simply falls back to the OAuth poll.
export function applyManagedStatusLine(
  config: HooksConfig,
  command: string,
  scriptFileName = getStatusLineScriptFileName(),
  policy: ManagedHookWritePolicy = 'replace'
): HooksConfig {
  const slot = getStatusLineSlotState(config, scriptFileName)
  if (slot === 'user' || (slot === 'managed' && policy === 'keep-existing')) {
    return config
  }
  return { ...config, statusLine: { type: 'command', command } }
}

export function removeManagedStatusLine(
  config: HooksConfig,
  scriptFileName = getStatusLineScriptFileName()
): { config: HooksConfig; changed: boolean } {
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  const current = config.statusLine
  const currentCommand =
    isPlainObject(current) && typeof current.command === 'string' ? current.command : null
  if (!currentCommand || !isManagedCommand(currentCommand)) {
    return { config, changed: false }
  }
  const next = { ...config }
  delete next.statusLine
  return { config: next, changed: true }
}

export function removeManagedHooks(
  config: HooksConfig,
  scriptFileName = getManagedScriptFileName()
): {
  config: HooksConfig
  changed: boolean
} {
  const nextHooks = { ...config.hooks }
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  let changed = false

  for (const [eventName, definitions] of Object.entries(nextHooks)) {
    if (!Array.isArray(definitions)) {
      continue
    }
    const cleaned = removeManagedCommands(definitions, isManagedCommand)
    if (JSON.stringify(cleaned) !== JSON.stringify(definitions)) {
      changed = true
    }
    if (cleaned.length === 0) {
      delete nextHooks[eventName]
    } else {
      nextHooks[eventName] = cleaned
    }
  }

  return {
    config: { ...config, hooks: nextHooks },
    changed
  }
}
