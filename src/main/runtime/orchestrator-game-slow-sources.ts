import type { GameStaleSource } from '../../shared/orchestrator-game-state'

/**
 * How long one state read waits on its network sources together. Why 4 s: one `gh` call to a
 * blackholed GitHub hangs 30 s and a PR lookup chains several, while the mod gives up at 45 s.
 */
export const GAME_SLOW_SOURCE_BUDGET_MS = 4_000

const LAST_MAX_ENTRIES = 256

/**
 * How a source's last load went, for one whose load answers even when the provider failed: it
 * `answered`, it answered an `older` value in place of a failed lookup, or it `failed` with nothing.
 */
export type GameSourceHealth = 'answered' | 'older' | 'failed'

type Outcome = { ok: boolean; value: unknown; older?: boolean }

/** One state read: every source it reads shares the deadline its start set. */
export type GameSlowRead = {
  read: <T>(
    source: GameStaleSource,
    key: string,
    load: () => Promise<T | null>,
    healthOf?: () => GameSourceHealth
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
  private readonly inflight = new Map<string, Promise<Outcome>>()
  /** Keys whose failure streak began with a missed deadline; a load that answers ends it. */
  private readonly hung = new Map<string, true>()

  constructor(private readonly budgetMs: number = GAME_SLOW_SOURCE_BUDGET_MS) {}

  begin(): GameSlowRead {
    const endsAt = Date.now() + this.budgetMs
    const stale = new Set<GameStaleSource>()
    const read = async <T>(
      source: GameStaleSource,
      key: string,
      load: () => Promise<T | null>,
      healthOf?: () => GameSourceHealth
    ): Promise<T | null> => {
      const answered = await this.race(key, load, healthOf, endsAt - Date.now())
      if (answered === undefined) {
        this.keep(this.hung, key, true)
      }
      if (answered?.ok) {
        if (answered.older) {
          stale.add(source)
        }
        return answered.value as T | null
      }
      // Why not a failure with nothing known that never hung: an unconfigured tracker fails every
      // read, as before. Why after a hang: a provider in backoff fails fast until it answers (ORCA-1552).
      if (answered === undefined || this.last.has(key) || this.hung.has(key)) {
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
    healthOf: (() => GameSourceHealth) | undefined,
    waitMs: number
  ): Promise<Outcome | undefined> {
    const pending = this.inflight.get(key) ?? this.start(key, load, healthOf)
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
    load: () => Promise<unknown>,
    healthOf: (() => GameSourceHealth) | undefined
  ): Promise<Outcome> {
    const pending: Promise<Outcome> = Promise.resolve()
      .then(load)
      .then(
        (value) => {
          const health = healthOf?.() ?? 'answered'
          if (health === 'failed') {
            return { ok: false, value: null }
          }
          if (health === 'answered') {
            this.hung.delete(key)
          }
          this.keep(this.last, key, value)
          return { ok: true, value, older: health === 'older' }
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

  private keep<V>(map: Map<string, V>, key: string, value: V): void {
    map.delete(key)
    map.set(key, value)
    if (map.size > LAST_MAX_ENTRIES) {
      const oldest = map.keys().next().value
      if (oldest !== undefined) {
        map.delete(oldest)
      }
    }
  }
}
