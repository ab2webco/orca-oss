// ORCA-1718 stand-in: activates and closes paired-host tabs through our runtime/web-runtime-session.
import type { RuntimeSessionTabCloseReason } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  activateWebRuntimeSessionTab as activateOurWebRuntimeSessionTab,
  closeWebRuntimeSessionTab as closeOurWebRuntimeSessionTab
} from '../../web-runtime-session'
import {
  pairedTerminalTabCloseIntentStoreOf,
  settleWebSessionCloseReplay,
  type WebSessionCloseReplay
} from '../closing/web-session-close-replay'
import { matchesWebSessionIntentOwner } from '../identity/web-runtime-session-environment'
import { refreshWebRuntimeSessionTabsSnapshot } from '../inventory/web-runtime-session-snapshot'

/** Ours takes no leaf, focus fence or pairing revision, so those are not forwarded. */
export async function activateWebRuntimeSessionTab(args: {
  worktreeId: string
  tabId: string
  environmentId?: string | null
  /** The split pane the user picked; without it the host and focus intent pick the first. */
  leafId?: string | null
  /** The local tab visible at the gesture; later navigation away cancels the deferred focus. */
  expectedCurrentLocalTabId?: string | null
  expectedPairingRevision?: number
}): Promise<boolean> {
  return activateOurWebRuntimeSessionTab({
    worktreeId: args.worktreeId,
    tabId: args.tabId,
    environmentId: args.environmentId
  })
}

/** Only unknown-tab proves definitive absence and permits teardown; timeouts/disconnects merely mean retry later and may leave a live host tab. */
export type WebRuntimeSessionTabCloseOutcome = 'applied' | 'unknown-tab' | 'failed'

/** Ours answers only applied or not, and sends no pinned-close force or replay mark. */
export async function closeWebRuntimeSessionTab(args: {
  worktreeId: string
  tabId: string
  environmentId?: string | null
  reason: RuntimeSessionTabCloseReason
  publicationEpoch?: string | null
  terminalHandle?: string | null
  /** A replay's pairing; the call is refused if the environment was re-paired since. */
  expectedPairingRevision?: number
  /** The user confirmed closing a pinned tab; sent only to hosts that honour it. */
  force?: boolean
  /** A held close re-sent, not a fresh click; marked so only to hosts that accept the mark. */
  replay?: true
}): Promise<WebRuntimeSessionTabCloseOutcome> {
  const applied = await closeOurWebRuntimeSessionTab({
    worktreeId: args.worktreeId,
    tabId: args.tabId,
    environmentId: args.environmentId,
    reason: args.reason,
    ...(args.publicationEpoch !== undefined ? { publicationEpoch: args.publicationEpoch } : {}),
    ...(args.terminalHandle !== undefined ? { terminalHandle: args.terminalHandle } : {})
  })
  return applied ? 'applied' : 'failed'
}

/** Sends again the user closes a host snapshot proved reachable; see `takeDueWebSessionCloseReplays`. */
export async function replayWebSessionTabCloses(
  environmentId: string,
  replays: readonly WebSessionCloseReplay[]
): Promise<void> {
  // Our store holds no paired close intents, so every replay settles as done.
  const store = pairedTerminalTabCloseIntentStoreOf(() => ({}))
  for (const replay of replays) {
    // Why: the close was the old pairing's; a replacement host must never receive it.
    if (!matchesWebSessionIntentOwner(replay.owner)) {
      settleWebSessionCloseReplay(store, replay, true)
      continue
    }
    const outcome = await closeWebRuntimeSessionTab({
      worktreeId: replay.worktreeId,
      tabId: replay.hostTabIds[0],
      environmentId,
      reason: 'user',
      replay: true
    })
    if (settleWebSessionCloseReplay(store, replay, outcome !== 'failed') === 'gave-up') {
      // The host kept failing the close and its tab is shown again rather than hidden forever.
      await refreshWebRuntimeSessionTabsSnapshot(environmentId, replay.worktreeId, {
        acceptCurrentSnapshot: true
      })
    }
  }
}
