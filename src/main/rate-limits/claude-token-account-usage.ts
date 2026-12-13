import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ProviderRateLimits, RateLimitWindow } from '../../shared/rate-limit-types'

export const CLAUDE_AWAITING_LIVE_READING_ERROR = 'No reading yet'

export type ClaudeLiveUsageReading = {
  session: RateLimitWindow | null
  weekly: RateLimitWindow | null
  updatedAt: number
}

type PersistedReadings = {
  version: number
  readingsByAccountId: Record<string, ClaudeLiveUsageReading>
}

function windowHolds(
  window: RateLimitWindow | null,
  updatedAt: number,
  now: number
): RateLimitWindow | null {
  if (!window) {
    return null
  }
  const endsAt = window.resetsAt ?? updatedAt + window.windowMinutes * 60_000
  return endsAt > now ? window : null
}

function isWindow(value: unknown): value is RateLimitWindow {
  const window = value as RateLimitWindow | null
  return (
    typeof window?.usedPercent === 'number' &&
    typeof window.windowMinutes === 'number' &&
    (window.resetsAt === null || typeof window.resetsAt === 'number')
  )
}

function sameWindow(left: RateLimitWindow | null, right: RateLimitWindow | null): boolean {
  return left?.usedPercent === right?.usedPercent && left?.resetsAt === right?.resetsAt
}

/**
 * The last 5h/7d reading each Claude account's own sessions reported through the statusline,
 * kept on this host across restarts: for an account that launches on a long-lived token it is
 * the only usage source, since that token lacks the user:profile scope the usage endpoint wants.
 */
export class ClaudeLiveUsageReadingStore {
  private readings: Map<string, ClaudeLiveUsageReading> | null = null
  private resolvedFilePath: string | null | undefined

  /** `filePath: null` keeps readings in memory; omit it for the default userData location. */
  constructor(filePath?: string | null) {
    if (filePath !== undefined) {
      this.resolvedFilePath = filePath
    }
  }

  record(accountId: string, reading: ClaudeLiveUsageReading): void {
    const readings = this.getReadings()
    const previous = readings.get(accountId)
    const next = {
      session: reading.session ?? previous?.session ?? null,
      weekly: reading.weekly ?? previous?.weekly ?? null,
      updatedAt: reading.updatedAt
    }
    readings.set(accountId, next)
    // Why: posts repeat the same values every turn; rewrite the file only when a value moved.
    if (
      !previous ||
      !sameWindow(previous.session, next.session) ||
      !sameWindow(previous.weekly, next.weekly)
    ) {
      this.persist()
    }
  }

  /** The windows of the account's last reading that have not reset by `now`; null when none hold. */
  get(accountId: string, now: number = Date.now()): ClaudeLiveUsageReading | null {
    const reading = this.getReadings().get(accountId)
    if (!reading) {
      return null
    }
    const session = windowHolds(reading.session, reading.updatedAt, now)
    const weekly = windowHolds(reading.weekly, reading.updatedAt, now)
    return session || weekly ? { session, weekly, updatedAt: reading.updatedAt } : null
  }

  private getReadings(): Map<string, ClaudeLiveUsageReading> {
    this.readings ??= this.load()
    return this.readings
  }

  private getFilePath(): string | null {
    if (this.resolvedFilePath === undefined) {
      try {
        this.resolvedFilePath = join(
          app.getPath('userData'),
          'claude-runtime-auth',
          'live-usage-readings.json'
        )
      } catch {
        // Unit tests / pre-app-ready: readings still hold for this process.
        this.resolvedFilePath = null
      }
    }
    return this.resolvedFilePath
  }

  private load(): Map<string, ClaudeLiveUsageReading> {
    const readings = new Map<string, ClaudeLiveUsageReading>()
    const filePath = this.getFilePath()
    if (!filePath || !existsSync(filePath)) {
      return readings
    }
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as Partial<PersistedReadings>
      for (const [accountId, raw] of Object.entries(parsed?.readingsByAccountId ?? {})) {
        const session = isWindow(raw?.session) ? raw.session : null
        const weekly = isWindow(raw?.weekly) ? raw.weekly : null
        if ((session || weekly) && typeof raw.updatedAt === 'number') {
          readings.set(accountId, { session, weekly, updatedAt: raw.updatedAt })
        }
      }
    } catch {
      // A corrupt file degrades to "no reading yet", never to a failed usage read.
    }
    return readings
  }

  private persist(): void {
    const filePath = this.getFilePath()
    if (!filePath) {
      return
    }
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      const now = Date.now()
      const readingsByAccountId: Record<string, ClaudeLiveUsageReading> = {}
      for (const [accountId, reading] of this.getReadings()) {
        // Why: a reading whose windows all reset is dead weight, and of a removed account too.
        if (this.get(accountId, now)) {
          readingsByAccountId[accountId] = reading
        }
      }
      const payload: PersistedReadings = { version: 1, readingsByAccountId }
      const tmpFile = `${filePath}.${process.pid}.tmp`
      writeFileSync(tmpFile, JSON.stringify(payload), 'utf-8')
      renameSync(tmpFile, filePath)
    } catch (error) {
      console.warn('[claude-rate-limits] failed to persist live usage readings:', error)
    }
  }
}

function hasUsageWindow(limits: ProviderRateLimits): boolean {
  return Boolean(limits.session || limits.weekly || limits.fableWeekly)
}

/**
 * What a long-lived-token account shows when its stored-login usage read came back empty.
 * Why: that read describes the /login credential, not the token every launch runs on, so its
 * failure never means "sign in"; the account's own sessions are the reading (ORCA-1713).
 */
export function settleTokenAccountUsage(
  fresh: ProviderRateLimits,
  reading: ClaudeLiveUsageReading | null
): ProviderRateLimits {
  if (fresh.status !== 'error' || hasUsageWindow(fresh)) {
    return fresh
  }
  if (!reading) {
    const retryAtMs = fresh.usageMetadata?.retryAtMs
    return {
      provider: 'claude',
      session: null,
      weekly: null,
      updatedAt: fresh.updatedAt,
      error: CLAUDE_AWAITING_LIVE_READING_ERROR,
      status: 'error',
      usageMetadata: { awaitingLiveReading: true, ...(retryAtMs ? { retryAtMs } : {}) }
    }
  }
  return {
    provider: 'claude',
    session: reading.session,
    weekly: reading.weekly,
    updatedAt: reading.updatedAt,
    error: null,
    status: 'ok',
    usageMetadata: { source: 'live-session', lastSuccessfulSource: 'live-session' }
  }
}
