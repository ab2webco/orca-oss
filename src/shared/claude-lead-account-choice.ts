/**
 * Which managed Claude account to name when Orca opens a new tab for a lead, so the lead keeps the
 * account its pane runs on (ORCA-1837). Undefined names none.
 *
 * Why not always name it: a shared pane's account named for a launch makes an isolated launch, which
 * the host refuses while that pane holds the account's login. So a shared pane's account is named only
 * when a new tab here would get another one.
 */
export function claudeAccountToNameOf(args: {
  /** The pane's account; `accountId: null` is the machine's own Claude login, which no launch can name. */
  pane: { accountId: string | null; pinned: boolean } | null
  /** What a new tab here gets with none named; undefined when Orca cannot tell. */
  newTab: string | null | undefined
}): string | undefined {
  const { pane, newTab } = args
  if (!pane?.accountId) {
    return undefined
  }
  if (pane.pinned) {
    return pane.accountId
  }
  return newTab === undefined || newTab === pane.accountId ? undefined : pane.accountId
}
