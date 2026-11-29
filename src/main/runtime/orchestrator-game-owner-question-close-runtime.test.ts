import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { GameHistoryRecord } from '../../shared/orchestrator-game-history'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))

import { OrcaRuntimeService } from './orca-runtime'

userData.dir = mkdtempSync(join(tmpdir(), 'orca-owner-question-close-'))
afterAll(() => rmSync(userData.dir, { recursive: true, force: true }))

// Why the casts: both project lookups are private, and a real one needs a scanned repo.
function runtimeOf(projectKey: string) {
  const runtime = new OrcaRuntimeService(null)
  const internals = runtime as unknown as {
    gameBoardProjectOf: () => Promise<unknown>
    gameHistoryProjectOf: () => Promise<unknown>
    ownerQuestionPushes: Promise<void>
  }
  vi.spyOn(internals, 'gameBoardProjectOf').mockResolvedValue({
    key: projectKey,
    isMember: false,
    memberTicket: null,
    lead: null
  })
  vi.spyOn(internals, 'gameHistoryProjectOf').mockResolvedValue({
    key: projectKey,
    worktreesById: new Map(),
    worktree: undefined
  })
  const dismissed = vi.spyOn(runtime, 'dismissMobileNotification')
  vi.spyOn(runtime, 'dispatchMobileNotification').mockImplementation(() => undefined)
  return {
    runtime,
    board: runtime.getGameBoard(),
    dismissed,
    settled: () => internals.ownerQuestionPushes
  }
}

const freed = (ticket: string): GameHistoryRecord => ({
  ticket,
  repo: null,
  branch: null,
  agent: 'claude',
  account: null,
  launchedAt: null,
  endedAt: new Date(Date.now() + 1000).toISOString(),
  outcome: 'merged',
  pr: '#41 merged',
  lastReport: null
})

// ORCA-1486: `game stop` and sweep write the freed member's history through this call.
describe('freeing a member closes the owner questions its ticket left open', () => {
  it("closes the freed ticket's question and dismisses its phone push", async () => {
    const { runtime, board, dismissed, settled } = runtimeOf('repo:close-1')
    const { question } = await board.askOwner({
      worktreeId: 'w',
      ticket: 'ORCA-7',
      question: 'Merge #41 today?'
    })
    const other = await board.askOwner({ worktreeId: 'w', ticket: 'ORCA-8', question: 'Tag?' })

    await runtime.recordGameHistory({ worktreeId: 'w', record: freed('ORCA-7') })
    await settled()

    const listed = await board.ownerQuestions({ worktreeId: 'w' })
    expect(listed.questions.map((one) => one.id)).toEqual([other.question.id])
    expect(listed.open).toBe(1)
    expect(dismissed).toHaveBeenCalledWith(`game-owner-question:${question.id}`)
    await expect(
      board.answerOwner({ worktreeId: 'w', id: question.id, text: 'Yes' })
    ).rejects.toThrow(/was closed .*: the member of each ticket it names was freed/)
    const audit = await board.ownerQuestions({ worktreeId: 'w', all: true, withdrawn: true })
    expect(audit.questions.find((one) => one.id === question.id)?.withdrawn).toMatchObject({
      by: 'freed',
      reason: null
    })
  })

  it('keeps a question open until the member of every ticket it names is freed', async () => {
    const { runtime, board } = runtimeOf('repo:close-2')
    const { question } = await board.askOwner({
      worktreeId: 'w',
      tickets: ['ORCA-7', 'ORCA-8'],
      question: 'Merge both?'
    })

    await runtime.recordGameHistory({ worktreeId: 'w', record: freed('ORCA-7') })
    expect((await board.ownerQuestions({ worktreeId: 'w' })).open).toBe(1)

    await runtime.recordGameHistory({ worktreeId: 'w', record: freed('orca-8') })
    const after = await board.ownerQuestions({ worktreeId: 'w', all: true, withdrawn: true })
    expect(after.open).toBe(0)
    expect(after.questions.find((one) => one.id === question.id)?.withdrawn?.by).toBe('freed')
  })
})
