import type { OrcaRuntimeService } from '../../orca-runtime'
import { AGENT_STARTUP_BLOCKED_PREFIX } from '../../../../shared/orchestrator-game-host-start-block'
import { GAME_EVENT_TEXT_MAX } from '../../../../shared/orchestrator-game-events'

/** The paired host a queued start runs on and the lead it posts for. */
export type QueuedStartHost = {
  host: string
  caller: { worktreeId?: string; terminalHandle?: string }
}

/**
 * Posts what a queued start on a paired host proved about that host: a start that reached ready
 * clears its start block, one that stopped at agent startup sets it, since the lead's launch
 * returned before either happened (ORCA-1798). Best-effort: the board is a placement hint.
 */
export async function postQueuedStartHostEvent(
  runtime: Pick<OrcaRuntimeService, 'getGameBoard'>,
  at: QueuedStartHost,
  label: string,
  outcome: { state?: string; reason?: string }
): Promise<void> {
  const text =
    outcome.state === 'ready'
      ? `Queued start of ${label} [ready]`
      : outcome.reason?.includes(AGENT_STARTUP_BLOCKED_PREFIX)
        ? `Queued start of ${label} failed: ${outcome.reason}`
        : null
  if (text === null) {
    return
  }
  await runtime
    .getGameBoard()
    .postEvent({
      ...at.caller,
      kind: outcome.state === 'ready' ? 'claimed' : 'failed',
      text: text.slice(0, GAME_EVENT_TEXT_MAX),
      host: at.host
    })
    .catch(() => undefined)
}
