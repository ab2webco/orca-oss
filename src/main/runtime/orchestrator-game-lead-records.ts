import { UNPLACED_PROJECT } from './orchestrator-game-lead-conversation'
import type { GameLeadRecord } from './orchestrator-game-lead-roster'
import type { GameLeadSession, GameLeadsDeps } from './orchestrator-game-lead-types'

/** The leads the roster keeps, by project; `pending` are the ones a restart has not matched to a pane yet. */
export class GameLeadRecords {
  readonly kept = new Map<string, GameLeadRecord>()
  readonly pending = new Map<string, GameLeadRecord>()
  private loaded: Promise<void> | null = null
  private loadedAtMs: number | null = null

  constructor(private readonly deps: Pick<GameLeadsDeps, 'roster' | 'now'>) {}

  get loadedAt(): number | null {
    return this.loadedAtMs
  }

  load(): Promise<void> {
    this.loaded ??= (async () => {
      this.loadedAtMs = (this.deps.now?.() ?? new Date()).getTime()
      const kept = (await this.deps.roster?.read().catch(() => [])) ?? []
      for (const one of kept) {
        if (one.projectKey !== UNPLACED_PROJECT) {
          this.kept.set(one.projectKey, one)
          this.pending.set(one.projectKey, one)
        }
      }
    })()
    return this.loaded
  }

  async remember(
    entry: { projectKey: string; project: string; label: string; at: string },
    paneKey: string | null,
    session: GameLeadSession | null
  ): Promise<void> {
    await this.load()
    this.pending.delete(entry.projectKey)
    this.kept.delete(entry.projectKey)
    // Why: one project per pane, as the directory keeps one per terminal.
    for (const [key, one] of this.kept) {
      if (one.paneKey === paneKey) {
        this.kept.delete(key)
        this.pending.delete(key)
      }
    }
    if (paneKey) {
      const { projectKey, project, label, at } = entry
      const sessionId = session?.sessionId ?? null
      this.kept.set(projectKey, { projectKey, project, paneKey, label, at, sessionId })
    }
    await this.persist()
  }

  async forget(projectKey: string): Promise<void> {
    await this.load()
    this.pending.delete(projectKey)
    if (this.kept.delete(projectKey)) {
      await this.persist()
    }
  }

  async persist(): Promise<void> {
    await this.deps.roster?.write([...this.kept.values()]).catch(() => undefined)
  }
}
