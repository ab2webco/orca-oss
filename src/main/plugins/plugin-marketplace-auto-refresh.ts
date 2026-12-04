import type { PluginMarketplaceSourceState } from './plugin-marketplace-projection'

export const MARKETPLACE_AUTO_REFRESH_STARTUP_DELAY_MS = 10_000
export const MARKETPLACE_AUTO_REFRESH_INTERVAL_MS = 60 * 60 * 1000
export const MARKETPLACE_AUTO_REFRESH_FRESH_FOR_MS = 10 * 60 * 1000
export const MARKETPLACE_AUTO_REFRESH_MAX_BACKOFF_MS = 24 * 60 * 60 * 1000

type MarketplaceRefresher = {
  listSources(): Promise<PluginMarketplaceSourceState[]>
  refreshSource(sourceId: string): Promise<PluginMarketplaceSourceState>
}

type TimerHandle = { cancel(): void }

type Backoff = { failures: number; retryAt: number }

export type PluginMarketplaceAutoRefreshOptions = {
  marketplace: MarketplaceRefresher
  isEnabled: () => boolean
  /** Called after a background pass changed at least one source's commit. */
  onChanged?: () => void
  onError?: (sourceId: string, error: unknown) => void
  now?: () => number
  setTimer?: (callback: () => void, delayMs: number) => TimerHandle
  startupDelayMs?: number
  intervalMs?: number
  freshForMs?: number
  maxBackoffMs?: number
}

function defaultSetTimer(callback: () => void, delayMs: number): TimerHandle {
  const timer = setTimeout(callback, delayMs)
  // Why: a pending catalog check must never keep the main process alive at quit.
  timer.unref?.()
  return { cancel: () => clearTimeout(timer) }
}

/** Refreshes marketplace snapshots in the background, one source at a time,
 * through the service's per-source refresh chain so it never races a manual
 * Refresh or fetches two sources at once. */
export class PluginMarketplaceAutoRefresh {
  private readonly options: Required<
    Omit<PluginMarketplaceAutoRefreshOptions, 'onChanged' | 'onError'>
  > &
    Pick<PluginMarketplaceAutoRefreshOptions, 'onChanged' | 'onError'>
  private readonly backoff = new Map<string, Backoff>()
  private timer: TimerHandle | null = null
  private running: Promise<void> | null = null
  private stopped = true

  constructor(options: PluginMarketplaceAutoRefreshOptions) {
    this.options = {
      now: Date.now,
      setTimer: defaultSetTimer,
      startupDelayMs: MARKETPLACE_AUTO_REFRESH_STARTUP_DELAY_MS,
      intervalMs: MARKETPLACE_AUTO_REFRESH_INTERVAL_MS,
      freshForMs: MARKETPLACE_AUTO_REFRESH_FRESH_FOR_MS,
      maxBackoffMs: MARKETPLACE_AUTO_REFRESH_MAX_BACKOFF_MS,
      ...options
    }
  }

  start(): void {
    if (!this.stopped) {
      return
    }
    this.stopped = false
    this.schedule(this.options.startupDelayMs)
  }

  stop(): void {
    this.stopped = true
    this.timer?.cancel()
    this.timer = null
  }

  /** One background pass; concurrent callers share the pass in flight. */
  runOnce(): Promise<void> {
    this.running ??= this.refreshDueSources().finally(() => {
      this.running = null
    })
    return this.running
  }

  private schedule(delayMs: number): void {
    this.timer?.cancel()
    this.timer = this.options.setTimer(() => {
      this.timer = null
      void this.runOnce().finally(() => {
        if (!this.stopped) {
          this.schedule(this.options.intervalMs)
        }
      })
    }, delayMs)
  }

  private async refreshDueSources(): Promise<void> {
    if (!this.options.isEnabled()) {
      return
    }
    let sources: PluginMarketplaceSourceState[]
    try {
      sources = await this.options.marketplace.listSources()
    } catch (error) {
      this.options.onError?.('*', error)
      return
    }
    let changed = false
    for (const source of sources) {
      if (this.stopped || !this.options.isEnabled() || !this.isDue(source)) {
        continue
      }
      try {
        const state = await this.options.marketplace.refreshSource(source.id)
        if (state.stale) {
          this.recordFailure(source.id, new Error(state.error ?? 'refresh failed'))
          continue
        }
        this.backoff.delete(source.id)
        changed ||= state.marketplace?.resolvedCommit !== source.marketplace?.resolvedCommit
      } catch (error) {
        this.recordFailure(source.id, error)
      }
    }
    if (changed) {
      this.options.onChanged?.()
    }
  }

  private isDue(source: PluginMarketplaceSourceState): boolean {
    const now = this.options.now()
    const backoff = this.backoff.get(source.id)
    if (backoff) {
      return now >= backoff.retryAt
    }
    const fetchedAt = source.marketplace?.fetchedAt
    // Why: the seed, a manual Refresh or a quick relaunch just fetched it; a
    // second clone would only spend the host's shared GitHub budget.
    return source.stale || fetchedAt === undefined || now - fetchedAt >= this.options.freshForMs
  }

  private recordFailure(sourceId: string, error: unknown): void {
    const failures = (this.backoff.get(sourceId)?.failures ?? 0) + 1
    const delay = Math.min(this.options.intervalMs * 2 ** failures, this.options.maxBackoffMs)
    this.backoff.set(sourceId, { failures, retryAt: this.options.now() + delay })
    this.options.onError?.(sourceId, error)
  }
}
