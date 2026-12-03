import type { GameStaleSource } from '../../shared/orchestrator-game-state'

/**
 * How long one state read waits on its network sources together. Why 4 s: one `gh` call to a
 * blackholed GitHub hangs 30 s and a PR lookup chains several, while the mod gives up at 45 s.
 */
export const GAME_SLOW_SOURCE_BUDGET_MS = 4_000

const LAST_MAX_ENTRIES = 256

/** One state read: every source it reads shares the deadline its start set. */
export type GameSlowRead = {
  read: <T>(
    source: GameStaleSource,
    key: string,
    load: () => Promise<T | null>
  ) => Promise<T | null>
  /** The sources past the deadline, or failing with an older answer shown, in first-seen order. */
  stale: () => GameStaleSource[]
}

/**
 * Network reads of the game state (PR and CI, tracker, member work) under one deadline per state
 * read. A source past it answers its last known value and is marked stale; its load runs on, and
 * a later read joins it instead of asking the provider again, so many panes cost one request.
 */
export class GameSlowSources {
  private readonly last = new Map<string, unknown>()
  private readonly inflight = new Map<string, Promise<{ ok: boolean; value: unknown }>>()

  constructor(private readonly budgetMs: number = GAME_SLOW_SOURCE_BUDGET_MS) {}

  begin(): GameSlowRead {
    const endsAt = Date.now() + this.budgetMs
    const stale = new Set<GameStaleSource>()
    const read = async <T>(
      source: GameStaleSource,
      key: string,
      load: () => Promise<T | null>
    ): Promise<T | null> => {
      const answered = await this.race(key, load, endsAt - Date.now())
      if (answered?.ok) {
        return answered.value as T | null
      }
      // Why not a failure with nothing known: an unconfigured tracker fails every read, as before.
      if (answered === undefined || this.last.has(key)) {
        stale.add(source)
      }
      return (this.last.get(key) as T | null | undefined) ?? null
    }
    return { read, stale: () => [...stale] }
  }

  /** The load's outcome, or undefined when the deadline came first. */
  private async race(
    key: string,
    load: () => Promise<unknown>,
    waitMs: number
  ): Promise<{ ok: boolean; value: unknown } | undefined> {
    const pending = this.inflight.get(key) ?? this.start(key, load)
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<undefined>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, waitMs), undefined)
    })
    try {
      return await Promise.race([pending, deadline])
    } finally {
      clearTimeout(timer)
    }
  }

  private start(
    key: string,
    load: () => Promise<unknown>
  ): Promise<{ ok: boolean; value: unknown }> {
    const pending = Promise.resolve()
      .then(load)
      .then(
        (value) => {
          this.remember(key, value)
          return { ok: true, value }
        },
        () => ({ ok: false, value: null })
      )
      .finally(() => {
        if (this.inflight.get(key) === pending) {
          this.inflight.delete(key)
        }
      })
    this.inflight.set(key, pending)
    return pending
  }

  private remember(key: string, value: unknown): void {
    this.last.delete(key)
    this.last.set(key, value)
    if (this.last.size > LAST_MAX_ENTRIES) {
      const oldest = this.last.keys().next().value
      if (oldest !== undefined) {
        this.last.delete(oldest)
      }
    }
  }
}
