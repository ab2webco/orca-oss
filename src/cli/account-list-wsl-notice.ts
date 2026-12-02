import { parseWslUncPath } from '../shared/wsl-paths'
import type { AccountListEntry } from '../shared/managed-account-list-entries'
import type { RuntimeClient } from './runtime-client'

export type ListedRepo = { path?: unknown; connectionId?: string | null }

// Why tolerant: the notice is advice, so a runtime that cannot list repos must not fail the list.
export async function readListedRepos(client: RuntimeClient): Promise<ListedRepo[]> {
  try {
    const repos = (await client.call<{ repos?: unknown }>('repo.list')).result.repos
    return Array.isArray(repos) ? (repos as ListedRepo[]) : []
  } catch {
    return []
  }
}

/** WSL distros that hold local repos but no managed Claude account, in repo order. */
export function wslDistrosWithoutClaudeAccount(
  entries: readonly AccountListEntry[],
  repos: readonly ListedRepo[]
): string[] {
  const wslAccounts = entries.filter(
    (entry) => entry.provider === 'claude' && entry.runtime === 'wsl'
  )
  // Why: a default-distro account may live in any of them; naming a covered distro sends the user to add a duplicate.
  if (wslAccounts.some((entry) => !entry.wslDistro)) {
    return []
  }
  const covered = new Set(wslAccounts.map((entry) => entry.wslDistro!.toLowerCase()))
  const missing = new Map<string, string>()
  for (const repo of repos) {
    if (repo.connectionId || typeof repo.path !== 'string') {
      continue
    }
    const distro = parseWslUncPath(repo.path)?.distro
    const key = distro?.toLowerCase()
    if (distro && key && !covered.has(key) && !missing.has(key)) {
      missing.set(key, distro)
    }
  }
  return [...missing.values()]
}

export function formatWslAccountNotices(distros: readonly string[]): string {
  return distros
    .map(
      (distro) =>
        `notice: WSL ${distro} holds local repos but has no managed Claude account. Add one in Settings → Accounts with Account location set to WSL.`
    )
    .join('\n')
}
