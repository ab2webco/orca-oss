import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import { agentProviderSessionsEqual } from '../../../shared/agent-session/lifecycle/resume/agent-provider-session-equality'
import {
  holdPaneResumeUntilShown,
  releasePaneResumeHold
} from '@/components/terminal-pane/session-restore/spawn-deferral/pane-spawn-deferral-registry'

type Records = Readonly<Record<string, SleepingAgentSessionRecord>>
type GuardedState = {
  sleepingAgentSessionsByPaneKey: Records
  clearSleepingAgentSession: (paneKey: string) => void
}
type GuardedStore = {
  getState: () => GuardedState
  subscribe: (listener: (state: GuardedState, previous: GuardedState) => void) => () => void
}

const holdsByPaneKey = new Map<string, () => boolean>()

function sharesConversationWithUnheldRecord(
  records: Records,
  held: SleepingAgentSessionRecord
): boolean {
  return Object.values(records).some(
    (other) =>
      !other.automaticResumeHeld &&
      other.agent === held.agent &&
      agentProviderSessionsEqual(held.agent, other.providerSession, held.providerSession)
  )
}

function syncHolds(store: GuardedStore): void {
  const { sleepingAgentSessionsByPaneKey: records, clearSleepingAgentSession } = store.getState()
  const held = Object.values(records).filter((record) => record.automaticResumeHeld)
  // Why: the workspace sweep ranks every live record of a conversation, so a held copy could clear the one that may resume.
  const yielding = held.filter((record) => sharesConversationWithUnheldRecord(records, record))
  for (const record of yielding) {
    clearSleepingAgentSession(record.paneKey)
  }
  const kept = new Set(
    held.filter((record) => !yielding.includes(record)).map((record) => record.paneKey)
  )
  for (const paneKey of kept) {
    if (holdsByPaneKey.has(paneKey)) {
      continue
    }
    const isHolding = (): boolean =>
      store.getState().sleepingAgentSessionsByPaneKey[paneKey]?.automaticResumeHeld === true
    holdPaneResumeUntilShown(paneKey, isHolding)
    holdsByPaneKey.set(paneKey, isHolding)
  }
  for (const [paneKey, isHolding] of holdsByPaneKey) {
    if (!kept.has(paneKey)) {
      releasePaneResumeHold(paneKey, isHolding)
      holdsByPaneKey.delete(paneKey)
    }
  }
}

/** Every record the paired-host repair held stays a deferred pane to the workspace resume sweep, from the state change that brings it in until a by-hand wake strips the hold. */
export function installHeldSleepingAgentGuard(store: GuardedStore): void {
  syncHolds(store)
  store.subscribe((state, previous) => {
    if (state.sleepingAgentSessionsByPaneKey !== previous.sleepingAgentSessionsByPaneKey) {
      syncHolds(store)
    }
  })
}
