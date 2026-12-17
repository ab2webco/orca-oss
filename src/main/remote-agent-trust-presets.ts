import type { AgentTrustPreset } from './agent-trust-presets'
import { withClaudeFolderTrust } from './claude-accounts/claude-folder-trust'
import { upsertProjectTrustLevelInContent } from './codex/config-toml-trust'
import { getActiveMultiplexer } from './ipc/ssh'
import { getSshFilesystemProvider } from './providers/ssh-filesystem-dispatch'
import type { FileReadResult, FileStat, IFilesystemProvider } from './providers/types'
import { isENOENT } from './ipc/filesystem-path-containment'
import { remoteLinkedWorktreeMainCheckoutOf } from './remote-linked-worktree-main-checkout'
import {
  isWindowsAbsolutePathLike,
  normalizeRuntimePathSeparators
} from '../shared/cross-platform-path'

export async function markRemoteAgentWorkspaceTrusted(args: {
  preset: AgentTrustPreset
  connectionId: string
  workspacePath: string
}): Promise<void> {
  const home = await resolveRemoteHome(args.connectionId)
  const fsProvider = getSshFilesystemProvider(args.connectionId)
  if (!home || !fsProvider) {
    return
  }

  const workspacePath = await canonicalizeRemoteWorkspacePath(fsProvider, args.workspacePath)
  if (args.preset === 'codex') {
    await markRemoteCodexProjectTrusted(fsProvider, home, workspacePath)
  } else if (args.preset === 'cursor') {
    await markRemoteCursorWorkspaceTrusted(fsProvider, home, workspacePath)
  } else if (args.preset === 'copilot') {
    await markRemoteCopilotFolderTrusted(fsProvider, home, workspacePath)
  }
}

/** Pre-accepts Claude's folder trust on the remote host; false when the config is left as it was. */
export async function markRemoteClaudeFolderTrusted(args: {
  connectionId: string
  workspacePath: string
  configDir?: string
}): Promise<boolean> {
  const home = await resolveRemoteHome(args.connectionId)
  const fsProvider = getSshFilesystemProvider(args.connectionId)
  if (!home || !fsProvider) {
    return false
  }
  const configDir = args.configDir?.trim()
    ? normalizeRuntimePathSeparators(args.configDir.trim()).replace(/\/$/, '')
    : home
  const configPath = `${configDir}/.claude.json`
  const workspacePath = await canonicalizeRemoteWorkspacePath(fsProvider, args.workspacePath)
  // Why: Claude 2.1.348+ asks to trust a linked worktree's whole repository, keyed by its main checkout (ORCA-1798).
  const repositoryPath = await remoteLinkedWorktreeMainCheckoutOf(fsProvider, workspacePath, home)
  // Why: the host's platform decides Claude's key shape, not this desktop's.
  const projectKeys = [workspacePath, ...(repositoryPath ? [repositoryPath] : [])].map((path) =>
    isWindowsAbsolutePathLike(path) ? normalizeRuntimePathSeparators(path) : path
  )
  // Why: the relay replace keeps the config's mode (it holds account data) and refuses if Claude saved in between.
  for (let attempt = 0; attempt < 3; attempt++) {
    let configStat: FileStat
    try {
      configStat = await fsProvider.stat(configPath)
    } catch (error) {
      // Why: no relay write can create it 0600, and a host Claude never ran on stops at onboarding anyway.
      if (isRemoteENOENT(error)) {
        return false
      }
      throw error
    }
    const realConfigPath = await fsProvider.realpath(configPath)
    const existing = await readRemoteTextFile(fsProvider, realConfigPath)
    const updated = withClaudeFolderTrust(existing, projectKeys)
    if (updated === null || !fsProvider.writeTerminalArtifact) {
      return false
    }
    if (updated === existing) {
      return true
    }
    try {
      await fsProvider.writeTerminalArtifact(realConfigPath, updated, {
        expectedRealPath: realConfigPath,
        expectedStatIdentity: remoteStatIdentity(configStat),
        maxBytes: Math.max(Buffer.byteLength(updated, 'utf8'), configStat.size)
      })
      return true
    } catch (error) {
      if (!(error instanceof Error && error.message === 'terminal_file_grant_stale')) {
        throw error
      }
    }
  }
  return false
}

/** The relay's dev:ino:nlink:size:mtime identity for its compare-before-rename. */
function remoteStatIdentity(stat: FileStat): string | null {
  const mtimeMs = stat.mtimeMs ?? stat.mtime
  if (typeof stat.dev === 'number' && typeof stat.ino === 'number') {
    return `${stat.dev}:${stat.ino}:${stat.nlink ?? 'unknown'}:${stat.size}:${mtimeMs}`
  }
  return `${stat.size}:${mtimeMs}`
}

export async function resolveRemoteHome(connectionId: string): Promise<string | null> {
  const mux = getActiveMultiplexer(connectionId)
  if (!mux || mux.isDisposed?.()) {
    return null
  }
  const result = (await mux.request('session.resolveHome', { path: '~' })) as {
    resolvedPath?: unknown
  }
  const home =
    typeof result.resolvedPath === 'string'
      ? normalizeRuntimePathSeparators(result.resolvedPath.trim())
      : ''
  return home &&
    (home.startsWith('/') || isWindowsAbsolutePathLike(home)) &&
    !hasRemotePathControlCharacter(home)
    ? home.replace(/\/$/, '')
    : null
}

function hasRemotePathControlCharacter(value: string): boolean {
  return value.includes(String.fromCharCode(0)) || value.includes('\r') || value.includes('\n')
}

async function canonicalizeRemoteWorkspacePath(
  fsProvider: IFilesystemProvider,
  workspacePath: string
): Promise<string> {
  try {
    return await fsProvider.realpath(workspacePath)
  } catch {
    return workspacePath
  }
}

export async function readRemoteTextFile(
  fsProvider: IFilesystemProvider,
  filePath: string
): Promise<string> {
  let result: FileReadResult
  try {
    result = await fsProvider.readFile(filePath)
  } catch (error) {
    // Why: only definitive absence may seed empty; a failed read would otherwise overwrite the user's config.
    if (isRemoteENOENT(error)) {
      return ''
    }
    throw error
  }
  if (result.isBinary) {
    throw new Error(`Refusing to rewrite non-text remote config: ${filePath}`)
  }
  return result.content
}

function isRemoteENOENT(error: unknown): boolean {
  // Why: the relay rebuilds remote errors without Node's .code; only the message survives.
  return (
    isENOENT(error) ||
    (error instanceof Error && /\bENOENT: no such file or directory\b/.test(error.message))
  )
}

async function markRemoteCodexProjectTrusted(
  fsProvider: IFilesystemProvider,
  remoteHome: string,
  workspacePath: string
): Promise<void> {
  const codexDir = `${remoteHome}/.codex`
  const configPath = `${codexDir}/config.toml`
  const existing = await readRemoteTextFile(fsProvider, configPath)
  const updated = upsertProjectTrustLevelInContent(existing, workspacePath, 'trusted', {
    // Why: workspacePath was resolved by the remote filesystem provider; local
    // realpath would canonicalize the wrong machine on SSH.
    alreadyCanonical: true
  })
  if (updated === existing) {
    return
  }
  await fsProvider.createDir(codexDir)
  await fsProvider.writeFile(configPath, updated)
}

async function markRemoteCursorWorkspaceTrusted(
  fsProvider: IFilesystemProvider,
  remoteHome: string,
  workspacePath: string
): Promise<void> {
  const slug = workspacePath.replace(/^[\\/]+/, '').replace(/[\\/:*?"<>|]+/g, '-')
  if (!slug) {
    return
  }
  const trustDir = `${remoteHome}/.cursor/projects/${slug}`
  const trustFile = `${trustDir}/.workspace-trusted`
  try {
    await fsProvider.stat(trustFile)
    return
  } catch {
    // Missing marker: write the same shape the local trust preset writes.
  }
  await fsProvider.createDir(trustDir)
  await fsProvider.writeFile(
    trustFile,
    `${JSON.stringify({ trustedAt: new Date().toISOString(), workspacePath }, null, 2)}\n`
  )
}

async function markRemoteCopilotFolderTrusted(
  fsProvider: IFilesystemProvider,
  remoteHome: string,
  workspacePath: string
): Promise<void> {
  const configDir = `${remoteHome}/.copilot`
  const configPath = `${configDir}/config.json`
  const raw = await readRemoteTextFile(fsProvider, configPath)
  let config: Record<string, unknown> = {}
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        config = parsed as Record<string, unknown>
      }
    } catch {
      return
    }
  }
  const existing = Array.isArray(config.trustedFolders) ? (config.trustedFolders as unknown[]) : []
  if (existing.includes(workspacePath)) {
    return
  }
  config.trustedFolders = [...existing.filter((entry) => typeof entry === 'string'), workspacePath]
  await fsProvider.createDir(configDir)
  await fsProvider.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`)
}
