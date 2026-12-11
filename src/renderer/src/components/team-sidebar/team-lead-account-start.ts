import type {
  NewTabAccountChoice,
  NewTabAccountDisabled,
  NewTabAccountRow
} from '../../../../shared/new-tab-account-choice'

/** How Start lead behaves for the accounts this host has (owner, ORCA-1652). */
export type LeadAccountStart =
  /** One way to start: the system login (null) or the only account; `known` false while unread. */
  | { kind: 'direct'; accountId: string | null; known: boolean }
  /** The only account cannot launch now, so Start says why instead of failing in the terminal. */
  | { kind: 'blocked'; accountId: string; reason: NewTabAccountDisabled }
  /** Several accounts: a picker with one preselected, which Enter starts. */
  | { kind: 'pick'; rows: NewTabAccountRow[]; preselectedId: string | null }

/**
 * One account starts at once; several open a picker on the project's last account while it can
 * still launch, else the native pick (most quota), else the first usable one.
 */
export function leadAccountStartOf(
  provider: { choice: NewTabAccountChoice } | null,
  remembered: string | null
): LeadAccountStart {
  if (!provider) {
    return { kind: 'direct', accountId: null, known: false }
  }
  const { choice } = provider
  if (choice.kind === 'own-login') {
    return { kind: 'direct', accountId: null, known: true }
  }
  const only = choice.rows.length === 1 ? choice.rows[0] : null
  if (only) {
    return only.disabled
      ? { kind: 'blocked', accountId: only.id, reason: only.disabled }
      : { kind: 'direct', accountId: only.id, known: true }
  }
  const usable = (id: string | null): boolean =>
    id !== null && choice.rows.some((row) => row.id === id && row.disabled === null)
  const preselectedId = usable(remembered)
    ? remembered
    : usable(choice.defaultId)
      ? choice.defaultId
      : (choice.rows.find((row) => row.disabled === null)?.id ?? null)
  return { kind: 'pick', rows: choice.rows, preselectedId }
}
