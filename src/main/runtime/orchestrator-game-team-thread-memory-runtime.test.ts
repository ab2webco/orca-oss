import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { GameHistoryRecord } from '../../shared/orchestrator-game-history'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))

import { OrcaRuntimeService } from './orca-runtime'

userData.dir = mkdtempSync(join(tmpdir(), 'orca-team-thread-memory-runtime-'))
afterAll(() => rmSync(userData.dir, { recursive: true, force: true }))
afterEach(() => {
  vi.useRealTimers()
})

// Why the casts: these paths are private, and real ones need a git repo and live PTYs.
type Internals = {
  gamePausedMembers: { forget: () => Promise<void> }
  gameHistory: { append: () => Promise<unknown[]> }
}

const record = (outcome: GameHistoryRecord['outcome']): GameHistoryRecord => ({
  ticket: 'ORCA-12',
  repo: null,
  branch: null,
  agent: 'codex',
  account: null,
  launchedAt: null,
  endedAt: '2026-12-12T10:05:00.000Z',
  outcome,
  pr: '#41 merged',
  lastReport: 'PR #41 merged into main'
})

function leadRuntime(): { runtime: OrcaRuntimeService; inboxChanged: () => number } {
  const runtime = new OrcaRuntimeService(null)
  const internals = runtime as unknown as Internals
  vi.spyOn(internals.gamePausedMembers, 'forget').mockResolvedValue(undefined)
  vi.spyOn(internals.gameHistory, 'append').mockResolvedValue([])
  const gameInboxChanged = vi.fn()
  runtime.setNotifier({ gameInboxChanged, gameFleetChanged: vi.fn() } as never)
  return { runtime, inboxChanged: () => gameInboxChanged.mock.calls.length }
}

describe("the Team thread's memory chips, through the runtime (ORCA-1702)", () => {
  it('reads back the lesson a freed member left, and tells an open Inbox to reread', async () => {
    const { runtime, inboxChanged } = leadRuntime()
    vi.useFakeTimers()

    await runtime.recordGameHistory({ worktreeId: 'wt-lead', record: record('merged') })
    await vi.advanceTimersByTimeAsync(250)

    expect(inboxChanged()).toBe(1)
    expect(await runtime.listGameLessonsKept({ worktreeId: 'wt-lead' })).toMatchObject([
      { kind: 'achievement', ticket: 'ORCA-12', what: 'Merged: PR #41 merged into main' }
    ])
  })

  it('tells the Inbox nothing when the outcome keeps no lesson', async () => {
    const { runtime, inboxChanged } = leadRuntime()
    vi.useFakeTimers()

    await runtime.recordGameHistory({ worktreeId: 'wt-lead', record: record('stopped') })
    await vi.advanceTimersByTimeAsync(250)

    expect(inboxChanged()).toBe(0)
  })
})
