import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { HostAdvisorHooks } from '../../shared/process-stats-types'

// The advisor plugin routes subagents on its own through Agent hooks it writes into Claude's
// settings.json, the home one and each managed account's, and they can outlive its module switches
// (ORCA-1606). Its installer knows its own entries by the script they run; so does this.

const AGENT_SCRIPT = '/adapters/claude/agent-model.ts'
const EVENTS = ['PreToolUse', 'PostToolUse', 'PostToolUseFailure'] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const runsAgentScript = (hook: unknown): boolean => {
  if (!isRecord(hook)) {
    return false
  }
  const first = Array.isArray(hook.args) ? hook.args[0] : undefined
  return [first, hook.command].some(
    (part) => typeof part === 'string' && part.replace(/\\/g, '/').trim().endsWith(AGENT_SCRIPT)
  )
}

/** Whether a settings.json holds the advisor's Agent hook on any of its events. */
export function hasAdvisorAgentHook(settingsJson: string | null): boolean {
  let settings: unknown
  try {
    settings = JSON.parse(settingsJson ?? 'null')
  } catch {
    return false
  }
  const hooks = isRecord(settings) && isRecord(settings.hooks) ? settings.hooks : {}
  return EVENTS.some((event) => {
    const groups = hooks[event]
    return (
      Array.isArray(groups) &&
      groups.some(
        (group) =>
          isRecord(group) &&
          typeof group.matcher === 'string' &&
          /\bAgent\b/.test(group.matcher) &&
          Array.isArray(group.hooks) &&
          group.hooks.some(runsAgentScript)
      )
    )
  })
}

const readText = (file: string): Promise<string | null> => readFile(file, 'utf8').catch(() => null)

/** Where the advisor's Agent hooks are on this host: home settings, managed accounts, both or none. */
export async function readAdvisorHooks(
  home: string,
  accountsRoot: string | null
): Promise<HostAdvisorHooks> {
  const accounts = accountsRoot
    ? await readdir(accountsRoot).catch((): string[] => [])
    : ([] as string[])
  const [global, ...perAccount] = await Promise.all([
    readText(path.join(home, '.claude', 'settings.json')),
    ...accounts.map((id) => readText(path.join(accountsRoot!, id, 'auth', 'settings.json')))
  ])
  const inGlobal = hasAdvisorAgentHook(global ?? null)
  const inAccounts = perAccount.some((one) => hasAdvisorAgentHook(one ?? null))
  return inGlobal ? (inAccounts ? 'both' : 'global') : inAccounts ? 'accounts' : 'none'
}
