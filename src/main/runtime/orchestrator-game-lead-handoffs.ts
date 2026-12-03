import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'
import type { GameBoardCaller, GameBoardProject } from './orchestrator-game-board'
import type { GameStoreNaming } from './orchestrator-game-store-names'

export const GAME_HANDOFF_TEXT_MAX = 200_000

export type GameHandoffSaved = { path: string; at: string }

const SUFFIX = '.handoff.md'

/** The latest handoff each project's lead wrote, kept on the Orca host and never in the repo (ORCA-1338). */
export class GameLeadHandoffs {
  constructor(
    private readonly deps: {
      dirOf: () => string
      projectOf: (caller: GameBoardCaller) => Promise<GameBoardProject>
      /** The project's registered live lead; null when none is live. */
      liveLeadOf: (projectKey: string) => Promise<string | null>
      paneOf: (handle: string) => string | null
      names?: GameStoreNaming
      now?: () => Date
    }
  ) {}

  async save(caller: GameBoardCaller, text: string): Promise<GameHandoffSaved> {
    const project = await this.deps.projectOf(caller)
    if (project.isMember) {
      throw new Error('Only the lead writes the handoff; a member reports to its lead.')
    }
    // Why: one file per project, so another pane of it must not replace the live lead's handoff.
    const live = await this.deps.liveLeadOf(project.key)
    if (live && !this.isCaller(live, caller.terminalHandle)) {
      throw new Error(`The project's lead is ${live}: run \`orca game handoff\` there.`)
    }
    const dir = this.deps.dirOf()
    await mkdir(dir, { recursive: true })
    const name =
      this.deps.names?.nameIn(dir, SUFFIX, project.key) ??
      createHash('sha256').update(project.key).digest('hex').slice(0, 32)
    const path = join(dir, `${name}${SUFFIX}`)
    await writeFileDurable(durableWriteTempPath(path), path, `${text}\n`)
    return { path, at: (this.deps.now?.() ?? new Date()).toISOString() }
  }

  // Why the pane too: a restart re-mints the lead pane's handle while the old one still resolves (ORCA-1221).
  private isCaller(lead: string, caller: string | undefined): boolean {
    if (!caller) {
      return false
    }
    const pane = this.deps.paneOf(lead)
    return lead === caller || (pane !== null && pane === this.deps.paneOf(caller))
  }
}
