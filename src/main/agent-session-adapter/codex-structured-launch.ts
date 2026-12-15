import { delimiter, dirname, isAbsolute } from 'node:path'
import { isWslUncPath } from '../../shared/wsl-paths'
import {
  getVersionManagerBinPaths,
  resolveCliCommandOrNull
} from '../../shared/node-cli-command-resolution'
import { getSpawnArgsForWindows } from '../win32-utils'
import type { CodexAppServerLaunch } from '../codex/app-server/codex-app-server-connection'
import { isExecutableFile } from '../startup/executable-on-path'
import { StructuredChatUnavailableError } from './claude-structured-launch'

/** What main hands the Codex chat at startup; null until then, so an early call fails plainly. */
export type CodexChatServices = {
  /**
   * The Codex home a launch for this account runs on, prepared like a Codex terminal's (trust,
   * hooks, the account's managed home); null means the person's own ~/.codex.
   */
  prepareCodexHome: (accountId: string | null, workspacePath: string) => string | null
  /** The SSH connection a repo runs on, if any. */
  repoConnectionId: (repoId: string) => string | null
  /** The person's saved codex command, when they set one. */
  codexCommandOverride: () => string | null
}

let services: CodexChatServices | null = null

export function attachCodexChatServices(next: CodexChatServices | null): void {
  services = next
}

export function codexChatServices(): CodexChatServices {
  if (!services) {
    throw new StructuredChatUnavailableError(
      'Codex chats are not ready yet; try again once Orca has finished starting.'
    )
  }
  return services
}

export type CodexStructuredWorktree = {
  id?: string
  path: string
  repoId: string
  codexAccountId?: string | null
}

export function resolveCodexCliPath(
  override: string | null,
  pathValue: string | undefined
): string | null {
  if (override && isAbsolute(override)) {
    return isExecutableFile(override) ? override : null
  }
  return resolveCliCommandOrNull('codex', { pathEnv: pathValue ?? null })
}

/** Why a worktree keeps its Codex terminal instead of a chat; null when a chat can open. */
export function codexChatRefusal(
  worktree: Pick<CodexStructuredWorktree, 'path' | 'repoId'>,
  adapter: CodexChatServices,
  pathValue: string | undefined
): { reason: 'remote' | 'chat-program'; message: string } | null {
  if (adapter.repoConnectionId(worktree.repoId)) {
    return {
      reason: 'remote',
      message: 'Codex chats run on this machine only; this worktree is on an SSH host.'
    }
  }
  if (isWslUncPath(worktree.path)) {
    // Why: the app-server would have to run inside the distro; that worktree keeps its terminal.
    return {
      reason: 'remote',
      message: 'Codex chats run on this machine only; this worktree is inside WSL.'
    }
  }
  if (!resolveCodexCliPath(adapter.codexCommandOverride(), pathValue)) {
    return {
      reason: 'chat-program',
      message: 'Codex was not found on PATH; install it or set its command in Settings.'
    }
  }
  return null
}

/**
 * The launch for a structured Codex chat: the person's codex as `codex app-server`, in the
 * worktree, on the pane's account home (its pin, else the selection), with the version manager's
 * node on PATH because an npm-installed codex is a node script.
 */
export function resolveCodexStructuredLaunch(
  worktree: CodexStructuredWorktree,
  adapter: CodexChatServices = codexChatServices(),
  baseEnv: NodeJS.ProcessEnv = process.env
): CodexAppServerLaunch {
  const refusal = codexChatRefusal(worktree, adapter, baseEnv.PATH)
  if (refusal) {
    throw new StructuredChatUnavailableError(refusal.message)
  }
  const cli = resolveCodexCliPath(adapter.codexCommandOverride(), baseEnv.PATH)!
  let home: string | null
  try {
    home = adapter.prepareCodexHome(worktree.codexAccountId ?? null, worktree.path)
  } catch (error) {
    // Why: a removed or unavailable account is the person's to fix, so the tab shows its words.
    throw new StructuredChatUnavailableError(error instanceof Error ? error.message : String(error))
  }
  const env: NodeJS.ProcessEnv = { ...baseEnv }
  delete env.ORCA_CODEX_HOME
  if (home) {
    env.CODEX_HOME = home
  } else {
    delete env.CODEX_HOME
  }
  const extraPath = [dirname(cli), ...getVersionManagerBinPaths()]
  env.PATH = [...extraPath, env.PATH ?? ''].filter(Boolean).join(delimiter)
  const { spawnCmd, spawnArgs } = getSpawnArgsForWindows(cli, ['app-server'])
  return { command: spawnCmd, args: spawnArgs, cwd: worktree.path, env }
}
