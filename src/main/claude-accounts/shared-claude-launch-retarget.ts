import {
  releaseClaudeLaunchRefreshChain,
  reserveClaudeLaunchRefreshChain
} from './live-claude-refresh-chain-claims'
import { sharedClaudeLaunchReservations } from './live-pty-account-state'

// Why: a launch's sync can drop an unusable selection after it reserved, and the
// spawn rejects a reservation whose account differs from the one the pane runs on.
export function retargetSharedClaudeAccountLaunch(
  reservationId: string | undefined,
  accountId: string | null
): void {
  if (
    !reservationId ||
    !sharedClaudeLaunchReservations.has(reservationId) ||
    sharedClaudeLaunchReservations.get(reservationId) === accountId
  ) {
    return
  }
  sharedClaudeLaunchReservations.set(reservationId, accountId)
  releaseClaudeLaunchRefreshChain(reservationId)
  reserveClaudeLaunchRefreshChain(reservationId, accountId)
}
