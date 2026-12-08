import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { gameStateOf } from '../hooks/game-state'
import { parseGameEvent } from '../../../../src/shared/orchestrator-game-events'
import { parseGameHistoryRecord } from '../../../../src/shared/orchestrator-game-history'
import { gameMetricsSummaryOf } from '../../../../src/shared/orchestrator-game-metrics-summary'

// Why recorded: the host's summary of this project's real stores, as `orca game state` sends it.
const recorded = JSON.parse(
  readFileSync(
    join(
      __dirname,
      '../../../../src/shared/__tests__/fixtures/orchestrator-game-recorded-stores.json'
    ),
    'utf8'
  )
) as { recordedAt: string; events: unknown[]; history: unknown[] }
const stores = {
  events: recorded.events.map(parseGameEvent).filter((one) => one !== null),
  history: recorded.history.map(parseGameHistoryRecord).filter((one) => one !== null)
}
const summary = gameMetricsSummaryOf(stores, {
  now: Date.parse(recorded.recordedAt),
  timezone: 'America/Bogota'
})
const accounts = [
  { email: 'lead@example.com', active: true, sessionPercent: 41, weeklyPercent: 12 },
  { email: 'spare@example.com', active: false, sessionPercent: null, weeklyPercent: 96 }
]
const stateWith = (metrics: unknown) =>
  gameStateOf({ config: {}, warnings: [], agents: [], metrics })

describe('metrics in the game state', () => {
  it("keeps the host's days, lead time and accounts", () => {
    const metrics = stateWith({ ...summary, claudeAccounts: accounts })?.metrics
    expect(metrics?.mergedPerDay).toEqual(summary.mergedPerDay)
    expect(metrics?.leadTime).toEqual(summary.leadTime)
    expect(metrics?.claudeAccounts).toEqual(accounts)
  })

  it('survives being read back from the state this mod stored', () => {
    const stored = stateWith({ ...summary, claudeAccounts: accounts })
    expect(gameStateOf(stored)?.metrics).toEqual(stored?.metrics)
  })

  it('leaves them out from an older host, a member, or a damaged value', () => {
    expect('metrics' in (stateWith(undefined) ?? {})).toBe(false)
    expect('metrics' in (stateWith({ mergedPerDay: 'x', leadTime: {} }) ?? {})).toBe(false)
    expect('metrics' in (stateWith({ mergedPerDay: [], leadTime: {} }) ?? {})).toBe(false)
  })

  it('drops a day or account it cannot read and keeps the rest', () => {
    const metrics = stateWith({
      mergedPerDay: [
        { day: '2026-10-29', merged: -1 },
        { day: '2026-10-30', merged: 2 }
      ],
      leadTime: { medianMs: 'soon', measured: 1 },
      claudeAccounts: [{ email: 7 }, { ...accounts[0], sessionPercent: 140 }]
    })?.metrics
    expect(metrics?.mergedPerDay).toEqual([{ day: '2026-10-30', merged: 2 }])
    expect(metrics?.leadTime).toEqual({ medianMs: null, measured: 1 })
    expect(metrics?.claudeAccounts).toEqual([{ ...accounts[0], sessionPercent: 100 }])
  })
})
