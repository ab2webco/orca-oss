import type { OrchestratorGameArcadeEngine } from '../../../../../../shared/orchestrator-game-arcade-file'
import type { OpenFile } from './open-file'

/** What our editor tabs carry beside upstream's OpenFile, which stays exactly upstream's so its code reads our tabs. */
export type OpenFileExtras = {
  /** A saved play of the game's runner beside Claude: transient, never persisted, never a file on disk. */
  arcade?: true
  /** Renewed by every saved play, so the Arcade tab remounts with a fresh run. */
  arcadeRunId?: number
  /** The built-in game this play runs, picked at random per play. */
  arcadeEngine?: OrchestratorGameArcadeEngine
  /** Gates autosave for restored dirty tabs until the conflict scan compares disk vs baseline. Not persisted. */
  pendingDiskBaselineVerification?: boolean
  /** Gates autosave during a live self-move echo's disk verification. Not persisted. */
  pendingLiveDiskVerification?: boolean
}

export type OurOpenFile = OpenFile & OpenFileExtras

export function isArcadeFile(file: object | undefined | null): boolean {
  return (file as OpenFileExtras | null | undefined)?.arcade === true
}
