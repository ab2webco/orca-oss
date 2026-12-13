const ACCOUNT_DISPLAY_NAME_MAX_CHARS = 80

/** A rename's name: trimmed and capped, or null to go back to the email. */
export function normalizeAccountDisplayName(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== 'string') {
    throw new Error('An account name must be text.')
  }
  const name = value.trim().slice(0, ACCOUNT_DISPLAY_NAME_MAX_CHARS)
  return name === '' ? null : name
}

/** The accounts with `accountId` renamed; throws when no account has that id. */
export function renameManagedAccount<T extends { id: string; displayName?: string }>(
  accounts: readonly T[],
  accountId: string,
  displayName: unknown
): T[] {
  const name = normalizeAccountDisplayName(displayName)
  if (!accounts.some((account) => account.id === accountId)) {
    throw new Error('That account no longer exists.')
  }
  return accounts.map((account) => {
    if (account.id !== accountId) {
      return account
    }
    const { displayName: _previous, ...rest } = account
    return (name ? { ...rest, displayName: name } : rest) as T
  })
}
