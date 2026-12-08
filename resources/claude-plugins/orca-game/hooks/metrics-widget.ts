import type { GameMetrics } from '../types'
import { isShape, oneOf, str } from './game-state-shapes'

type GameClaudeAccountUse = GameMetrics['claudeAccounts'][number]
type GameMetricsSource = NonNullable<GameMetrics['source']>

// The host sends at most 14 days and 8 accounts; the caps only bound a damaged state.
const DAYS_MAX = 31
const ACCOUNTS_MAX = 8
const percentOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null

const accountOf = (value: unknown): GameClaudeAccountUse[] => {
  const email = isShape(value) ? str(value.email) : undefined
  return isShape(value) && email !== undefined
    ? [
        {
          email,
          active: value.active === true,
          sessionPercent: percentOf(value.sessionPercent),
          weeklyPercent: percentOf(value.weeklyPercent)
        }
      ]
    : []
}

const sourceOf = (value: unknown): { source?: GameMetricsSource } => {
  const one = isShape(value) ? value : {}
  const kind = oneOf(one.kind, ['github', 'gitlab', 'game'] as const)
  const fetchedAt = str(one.fetchedAt)
  const repo = str(one.repo)
  return kind && fetchedAt && !Number.isNaN(Date.parse(fetchedAt))
    ? {
        source: {
          kind,
          fetchedAt,
          ...(repo && { repo }),
          ...(one.partial === true && { partial: true })
        }
      }
    : {}
}

/** The lead's delivery numbers from `orca game state` (ORCA-774); absent from an older host or a member. */
export const gameMetricsOf = (value: unknown): { metrics?: GameMetrics } => {
  if (!isShape(value) || !Array.isArray(value.mergedPerDay)) {
    return {}
  }
  const mergedPerDay = value.mergedPerDay.slice(-DAYS_MAX).flatMap((one) => {
    const day = isShape(one) ? str(one.day) : undefined
    const merged = isShape(one) ? one.merged : undefined
    return day !== undefined &&
      typeof merged === 'number' &&
      Number.isInteger(merged) &&
      merged >= 0
      ? [{ day, merged }]
      : []
  })
  if (mergedPerDay.length === 0) {
    return {}
  }
  const { medianMs, measured } = isShape(value.leadTime) ? value.leadTime : {}
  return {
    metrics: {
      mergedPerDay,
      leadTime: {
        medianMs: typeof medianMs === 'number' && medianMs >= 0 ? medianMs : null,
        measured:
          typeof measured === 'number' && Number.isInteger(measured) && measured >= 0 ? measured : 0
      },
      claudeAccounts: Array.isArray(value.claudeAccounts)
        ? value.claudeAccounts.flatMap(accountOf).slice(0, ACCOUNTS_MAX)
        : [],
      ...sourceOf(value.source)
    }
  }
}
