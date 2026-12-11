const KEY = 'orca.teamLead.accountByRepo'

function readAll(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string'
      )
    )
  } catch {
    return {}
  }
}

/** The Claude account this project's lead last started on, so Start lead offers it first. */
export function rememberedLeadAccountOf(repoId: string): string | null {
  return readAll()[repoId] ?? null
}

/** Keeps the account a lead started on for its project; null (system login) forgets it. */
export function rememberLeadAccount(repoId: string, accountId: string | null): void {
  const all = readAll()
  if (accountId) {
    all[repoId] = accountId
  } else {
    delete all[repoId]
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Why ignored: a full or blocked store only costs the preselection next time.
  }
}
