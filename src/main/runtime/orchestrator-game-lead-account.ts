/** Which Claude account a lead runs on, so a fresh lead keeps it (ORCA-1837). */

/** A managed account (`id`), or the machine's own Claude login (`id: null`); `label` names it to the person. */
export type GameLeadAccount = { id: string | null; label: string }

export const OWN_CLAUDE_LOGIN_LABEL = "this machine's own Claude login"

const messageOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim()

/**
 * Opens the fresh lead on the outgoing lead's managed account. Why the default after a refusal: the
 * project needs a lead even when that account was removed, and the note then says so.
 */
export async function launchOnLeadAccount(
  from: GameLeadAccount | null,
  launch: (accountId?: string) => Promise<string>
): Promise<{ handle: string; refused?: string }> {
  if (!from?.id) {
    return { handle: await launch() }
  }
  try {
    return { handle: await launch(from.id) }
  } catch (error) {
    return { handle: await launch(), refused: messageOf(error) }
  }
}

/** Null when the fresh lead runs where the outgoing one did, or when Orca cannot tell either. */
export function freshLeadAccountNoteOf(args: {
  from: GameLeadAccount | null
  to: GameLeadAccount | null
  refused?: string
}): string | null {
  const { from, to, refused } = args
  if (!from || (to && to.id === from.id)) {
    return null
  }
  const on = to ? `runs on ${to.label}` : 'runs on the account Orca gives a new tab here'
  if (refused !== undefined) {
    return `The fresh lead ${on}, not on ${from.label} like the outgoing lead: Orca could not open a tab on ${from.label} (${refused}).`
  }
  if (!to) {
    return null
  }
  // Why only this case: a launch names a managed account, while the own login is what it gets with none.
  return from.id === null
    ? `The fresh lead ${on}, not on ${from.label} like the outgoing lead: Orca opens a new tab on ${to.label} here, because it is pinned to this workspace or chosen as the default Claude account.`
    : `The fresh lead ${on}, not on ${from.label} like the outgoing lead.`
}
