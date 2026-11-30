import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../shared/constants'
import type { AppState } from '@/store/types'

/** A new terminal or agent tab can open while its row is folded or scrolled away (ORCA-1192); the floating terminal has no row. */
export function revealNewTerminalOwnerRow(
  state: Pick<AppState, 'revealWorktreeInSidebar'> &
    Partial<Pick<AppState, 'pendingRevealWorktree'>>,
  worktreeId: string
): void {
  // Why: an activation that launches into its row already asked for a stronger reveal; a passive one would replace it.
  if (
    worktreeId !== FLOATING_TERMINAL_WORKTREE_ID &&
    state.pendingRevealWorktree?.worktreeId !== worktreeId
  ) {
    state.revealWorktreeInSidebar(worktreeId, { passive: true })
  }
}
