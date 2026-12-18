import { isAbsolute } from 'node:path'
import type { ClaudeAccountSelectionTarget } from '../claude-accounts/runtime-selection'
import type { ClaudeSdkConnectionLaunch } from '../claude/claude-sdk-connection'
import { claudeSdkLaunchEnv, type ClaudeSdkLaunchAccount } from '../claude/claude-sdk-launch-env'
import { findExecutableOnPath, isExecutableFile } from '../startup/executable-on-path'

/** What main hands the adapter at startup; null until then, so a call before it fails plainly. */
export type AgentSessionAdapterServices = {
  prepareClaudeAuth: (target: ClaudeAccountSelectionTarget) => Promise<ClaudeSdkLaunchAccount>
  /** The SSH connection a repo runs on, if any. */
  repoConnectionId: (repoId: string) => string | null
  /** The person's saved claude command, when they set one. */
  claudeCommandOverride: () => string | null
  /** The config dir a chat on this account (null: no pin) launches with, or null when it cannot. */
  claudeConfigDir: (accountId: string | null) => string | null
  /** Orca's userData dir, where the PTY shims a chat's shell needs live (ORCA-1799). */
  userDataPath: () => string | null
}

let services: AgentSessionAdapterServices | null = null
const attachListeners = new Set<() => void>()

export function attachAgentSessionAdapterServices(next: AgentSessionAdapterServices | null): void {
  services = next
  if (next) {
    for (const listener of attachListeners) {
      listener()
    }
  }
}

/** Runs `listener` once services are attached (now, if they already are) and on every reattach. */
export function whenAgentSessionAdapterServicesAttach(listener: () => void): void {
  attachListeners.add(listener)
  if (services) {
    listener()
  }
}

export function agentSessionAdapterServices(): AgentSessionAdapterServices {
  if (!services) {
    throw new Error(
      'Structured chats are not ready yet; try again once Orca has finished starting.'
    )
  }
  return services
}

export type ClaudeStructuredWorktree = {
  id?: string
  path: string
  repoId: string
  claudeAccountId?: string | null
}

export class StructuredChatUnavailableError extends Error {}

export function resolveClaudeCliPath(
  override: string | null,
  pathValue: string | undefined
): string | null {
  if (override && isAbsolute(override)) {
    return isExecutableFile(override) ? override : null
  }
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude']
  for (const name of names) {
    const found = findExecutableOnPath(name, pathValue)
    if (found) {
      return found
    }
  }
  return null
}

/**
 * The launch for a structured Claude chat in a worktree: the pane's own account (its pin, else the
 * selection), the person's own claude, and upstream's base options so settings, hooks, plugins,
 * skills and MCP load from the account's config dir.
 */
export async function resolveClaudeStructuredLaunch(
  worktree: ClaudeStructuredWorktree,
  adapter: AgentSessionAdapterServices = agentSessionAdapterServices(),
  baseEnv: NodeJS.ProcessEnv = process.env
): Promise<ClaudeSdkConnectionLaunch> {
  if (adapter.repoConnectionId(worktree.repoId)) {
    // Why: the SDK runs the CLI as a local child; an SSH worktree keeps its terminal chat.
    throw new StructuredChatUnavailableError(
      'Structured chats run on this machine only; this worktree is on an SSH host.'
    )
  }
  const account = await adapter
    .prepareClaudeAuth({ runtime: 'host', overrideAccountId: worktree.claudeAccountId ?? null })
    .catch((error: unknown) => {
      // Why: a removed or wrong-runtime account is the person's to fix, so the tab shows its words.
      throw new StructuredChatUnavailableError(
        error instanceof Error ? error.message : String(error)
      )
    })
  const env = claudeSdkLaunchEnv(baseEnv, account, { userDataPath: adapter.userDataPath() })
  const cli = resolveClaudeCliPath(adapter.claudeCommandOverride(), env.PATH)
  if (!cli) {
    throw new StructuredChatUnavailableError(
      'Claude Code was not found on PATH; install it or set its command in Settings.'
    )
  }
  return {
    cwd: worktree.path,
    env,
    pathToClaudeCodeExecutable: cli,
    options: {
      settingSources: ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      includePartialMessages: true
    }
  }
}
