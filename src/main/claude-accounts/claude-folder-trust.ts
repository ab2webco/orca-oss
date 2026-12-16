import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { getLinkedWorktreeMainRepoRoot } from '../git/repo'
import { isTooBroadForRepositoryTrust } from '../../shared/claude-repository-trust-scope'

// Why: Claude's own default project entry (2.1.310); a bare `{ hasTrustDialogAccepted }` entry leaves fields it reads undefined.
export const DEFAULT_CLAUDE_PROJECT_CONFIG = {
  allowedTools: [],
  mcpContextUris: [],
  mcpServers: {},
  enabledMcpjsonServers: [],
  disabledMcpjsonServers: [],
  hasClaudeMdExternalIncludesApproved: false,
  hasClaudeMdExternalIncludesWarningShown: false
}

/** The config file Claude reads at launch: `<CLAUDE_CONFIG_DIR>/.claude.json`, else `~/.claude.json`. */
export function claudeConfigFilePathOf(
  env: Readonly<Record<string, string | undefined>>,
  homeDir: string = homedir()
): string {
  const configDir = env.CLAUDE_CONFIG_DIR?.trim()
  return configDir ? join(configDir, '.claude.json') : join(homeDir, '.claude.json')
}

/** The main checkout of a linked worktree: the repository Claude asks to trust with the worktree; null for any other folder, or one as broad as a home or a root. */
export function claudeRepositoryTrustPathOf(
  folderPath: string,
  home: string = homedir()
): string | null {
  const mainCheckout = getLinkedWorktreeMainRepoRoot(folderPath)
  return mainCheckout &&
    mainCheckout !== folderPath &&
    !isTooBroadForRepositoryTrust(mainCheckout, home)
    ? mainCheckout
    : null
}

/** The folder itself, plus its main checkout when it is a linked worktree. */
export function claudeFolderTrustPathsOf(folderPath: string): string[] {
  const repository = claudeRepositoryTrustPathOf(folderPath)
  return repository ? [folderPath, repository] : [folderPath]
}

/** Whether Claude starts in `folderPaths[0]` (its cwd; the rest are fallbacks) without its trust prompt; for a linked worktree its repository decides alone. */
export async function isClaudeFolderTrusted(args: {
  configFilePath: string
  folderPaths: readonly string[]
}): Promise<boolean> {
  let config: unknown
  try {
    config = JSON.parse(await readFile(args.configFilePath, 'utf8'))
  } catch {
    return false
  }
  if (!isRecord(config) || !isRecord(config.projects)) {
    return false
  }
  const projects = config.projects
  const trusts = (folderPath: string): boolean => {
    const project = projects[claudeProjectKeyOf(folderPath)]
    return isRecord(project) && project.hasTrustDialogAccepted === true
  }
  // Why: since 2.1.348 Claude asks to trust the whole repository from a worktree whose main checkout's settings.local.json sets hooks, statusLine or env, whatever the worktree's own entry says (ORCA-1798).
  const repository = args.folderPaths[0] ? claudeRepositoryTrustPathOf(args.folderPaths[0]) : null
  return repository ? trusts(repository) : args.folderPaths.some(trusts)
}

/** Claude keys `projects` by the folder with forward slashes on Windows. */
export function claudeProjectKeyOf(
  folderPath: string,
  platform: NodeJS.Platform = process.platform
): string {
  return platform === 'win32' ? folderPath.replaceAll('\\', '/') : folderPath
}

/** The config with the trust dialog accepted for every key; null when it is not a JSON object Orca may rewrite. */
export function withClaudeFolderTrust(
  content: string,
  projectKeys: readonly string[]
): string | null {
  let config: unknown = {}
  if (content.trim()) {
    try {
      config = JSON.parse(content)
    } catch {
      return null
    }
  }
  if (!isRecord(config)) {
    return null
  }
  const projects = isRecord(config.projects) ? { ...config.projects } : {}
  let changed = false
  for (const key of projectKeys) {
    const project = projects[key]
    if (isRecord(project) && project.hasTrustDialogAccepted === true) {
      continue
    }
    projects[key] = isRecord(project)
      ? { ...project, hasTrustDialogAccepted: true }
      : { ...DEFAULT_CLAUDE_PROJECT_CONFIG, hasTrustDialogAccepted: true }
    changed = true
  }
  return changed ? `${JSON.stringify({ ...config, projects }, null, 2)}\n` : content
}

/** Pre-accepts Claude's trust dialog for an Orca workspace, and for a linked worktree its repository, in the config that launch will read. */
export async function markClaudeFolderTrusted(args: {
  configFilePath: string
  folderPath: string
}): Promise<void> {
  // Why: Claude compares against its realpath'd cwd; an Orca path under a symlinked parent would miss. Git already gives the repository resolved.
  const resolved = await realpath(args.folderPath).catch(() => args.folderPath)
  const repository = claudeRepositoryTrustPathOf(args.folderPath)
  const keys = [
    ...new Set(
      [args.folderPath, resolved, ...(repository ? [repository] : [])].map((path) =>
        claudeProjectKeyOf(path)
      )
    )
  ]
  await rewriteClaudeConfigFile(args.configFilePath, (existing) =>
    withClaudeFolderTrust(existing, keys)
  )
}

/** Rewrites Claude's config file through `transform` (null or the same text: leave it), atomically. */
export async function rewriteClaudeConfigFile(
  configFilePath: string,
  transform: (existing: string) => string | null
): Promise<void> {
  // Why: a running Claude rewrites this file too; re-read before publishing so its save is not clobbered.
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await readConfigText(configFilePath)
    const next = transform(existing ?? '')
    if (next === null || next === (existing ?? '')) {
      return
    }
    const mode = await stat(configFilePath).then(
      (info) => info.mode & 0o777,
      () => 0o600
    )
    await mkdir(dirname(configFilePath), { recursive: true })
    const tmpPath = `${configFilePath}.${process.pid}.${randomUUID()}.tmp`
    try {
      await writeFile(tmpPath, next, { encoding: 'utf8', mode })
      if ((await readConfigText(configFilePath)) === existing) {
        await rename(tmpPath, configFilePath)
        return
      }
    } finally {
      await rm(tmpPath, { force: true })
    }
  }
}

async function readConfigText(configFilePath: string): Promise<string | null> {
  try {
    return await readFile(configFilePath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw error
  }
}

/** Dispatched workers and game members paste a brief right after launch; a trust prompt would swallow it. */
export function claudeLaunchRequiresFolderTrust(args: {
  launchAgent?: string
  orchestrationWorker?: boolean
  orchestrationGameMember?: boolean
}): boolean {
  return (
    args.launchAgent === 'claude' &&
    (args.orchestrationWorker === true || args.orchestrationGameMember === true)
  )
}

export function claudeFolderTrustRequiredMessage(
  folderPath: string,
  configFilePath: string
): string {
  return `Claude Code has not accepted the folder trust for ${folderPath} in ${configFilePath}. Open that folder in Claude Code, accept the trust prompt, then launch again.`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
