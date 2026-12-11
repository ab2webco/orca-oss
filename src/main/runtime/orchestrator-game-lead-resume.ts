import type { GameLeadEntry, GameLeadDirectory } from './orchestrator-game-lead-directory'
import { panesOfLeadConversation } from './orchestrator-game-lead-conversation'
import type { GameLeadRecords } from './orchestrator-game-lead-records'
import { resumeFailureOfError } from './orchestrator-game-lead-sessions'
import type {
  GameLeadRegistration,
  GameLeadSession,
  GameLeadsDeps
} from './orchestrator-game-lead-types'

/** What reopening a kept lead touches in GameLeads: its live listing, its records and its deps. */
export type GameLeadParts = {
  directory: GameLeadDirectory
  records: GameLeadRecords
  deps: GameLeadsDeps
}

/** Reopens the kept conversation in its own pane and lists that pane as the project's lead. */
export async function resumeStoredLead(
  parts: GameLeadParts,
  stored: GameLeadSession,
  entryOf: (handle: string) => GameLeadEntry
): Promise<GameLeadRegistration> {
  const [holding] = await panesOfLeadConversation(parts.deps, stored)
  if (holding) {
    // Why: resuming beside a live pane runs two leads on one conversation (ORCA-1283).
    const entry = entryOf(holding)
    parts.directory.register(entry)
    await parts.records.remember(entry, parts.deps.paneOf?.(holding) ?? null, stored)
    await parts.deps.focus?.(holding).catch(() => undefined)
    return { registered: false, live: { handle: holding } }
  }
  if (!parts.deps.resume) {
    return { registered: false }
  }
  try {
    const handle = await parts.deps.resume(stored)
    const entry = entryOf(handle)
    parts.directory.register(entry)
    await parts.records.remember(entry, parts.deps.paneOf?.(handle) ?? null, stored)
    return { registered: false, resumed: { handle } }
  } catch (error) {
    const resumeError = error instanceof Error ? error.message : String(error)
    const resumeFailure = resumeFailureOfError(error)
    return { registered: false, resumeError, ...(resumeFailure ? { resumeFailure } : {}) }
  }
}
