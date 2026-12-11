import { readFile } from 'node:fs/promises'
import { DEFAULT_CLAUDE_PROJECT_CONFIG, rewriteClaudeConfigFile } from './claude-folder-trust'

// Each one, unanswered in the account's own config, opens a dialog before the first prompt (2.1.345).
const PROJECT_APPROVALS = [
  'hasTrustDialogAccepted',
  'hasClaudeMdExternalIncludesApproved',
  'enableAllProjectMcpServers'
] as const

type Config = Record<string, unknown>

function isRecord(value: unknown): value is Config {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function names(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

/** What the user answered for one folder; null when there is nothing to carry. */
function projectAnswers(entry: unknown): Config | null {
  if (!isRecord(entry)) {
    return null
  }
  const answers: Config = {}
  for (const key of PROJECT_APPROVALS) {
    if (entry[key] === true) {
      answers[key] = true
    }
  }
  for (const key of ['enabledMcpjsonServers', 'disabledMcpjsonServers'] as const) {
    if (names(entry[key]).length > 0) {
      answers[key] = names(entry[key])
    }
  }
  return Object.keys(answers).length > 0 ? answers : null
}

function mergeProject(own: Config, answers: Config): Config {
  const next: Config = { ...own }
  for (const key of PROJECT_APPROVALS) {
    if (answers[key] === true) {
      next[key] = true
    }
  }
  const enabled = names(own.enabledMcpjsonServers)
  const disabled = names(own.disabledMcpjsonServers)
  // Why: a server this account already decided on keeps that decision.
  const undecided = (name: string): boolean => !enabled.includes(name) && !disabled.includes(name)
  const addEnabled = names(answers.enabledMcpjsonServers).filter(undecided)
  const addDisabled = names(answers.disabledMcpjsonServers).filter(undecided)
  if (addEnabled.length > 0) {
    next.enabledMcpjsonServers = [...enabled, ...addEnabled]
  }
  if (addDisabled.length > 0) {
    next.disabledMcpjsonServers = [...disabled, ...addDisabled]
  }
  return next
}

/**
 * The vault config with the user's own first-run answers added (ORCA-1687, S3a): folder trust,
 * .mcp.json server choices, external CLAUDE.md imports and the bypass-permissions warning. Only
 * acceptances travel, and only into what the account has not answered itself; a refusal stays
 * with the user's own config. Null when the vault config is not a JSON object Orca may rewrite.
 */
export function withFirstRunAnswers(content: string, user: Config): string | null {
  let vault: unknown = {}
  if (content.trim()) {
    try {
      vault = JSON.parse(content)
    } catch {
      return null
    }
  }
  if (!isRecord(vault)) {
    return null
  }
  const next: Config = { ...vault }
  if (user.bypassPermissionsModeAccepted === true) {
    next.bypassPermissionsModeAccepted = true
  }
  const projects = isRecord(vault.projects) ? { ...vault.projects } : {}
  for (const [path, entry] of Object.entries(isRecord(user.projects) ? user.projects : {})) {
    const answers = projectAnswers(entry)
    const own = projects[path]
    if (answers && (own === undefined || isRecord(own))) {
      projects[path] = mergeProject(own ?? { ...DEFAULT_CLAUDE_PROJECT_CONFIG }, answers)
    }
  }
  if (Object.keys(projects).length > 0) {
    next.projects = projects
  }
  return JSON.stringify(next) === JSON.stringify(vault)
    ? content
    : `${JSON.stringify(next, null, 2)}\n`
}

/** Adds the answers in the user's own Claude config to a managed account's vault config. */
export async function carryFirstRunAnswersIntoVault(args: {
  userConfigFilePath: string
  vaultConfigFilePath: string
}): Promise<void> {
  let user: unknown
  try {
    user = JSON.parse(await readFile(args.userConfigFilePath, 'utf8'))
  } catch {
    return
  }
  if (!isRecord(user)) {
    return
  }
  await rewriteClaudeConfigFile(args.vaultConfigFilePath, (existing) =>
    withFirstRunAnswers(existing, user)
  )
}
