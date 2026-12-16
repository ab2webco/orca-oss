import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './orchestration/db'
import { freshLeadRunOf, takeOverGameLeadRun } from './orchestrator-game-lead-run-takeover'
import { GameLeads } from './orchestrator-game-leads'
import type { GameBoardProject } from './orchestrator-game-board'

const OLD_PANE = '11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222'
const NEW_PANE = '33333333-3333-4333-8333-333333333333:44444444-4444-4444-8444-444444444444'
const directories: string[] = []
const databases: OrchestrationDb[] = []

afterEach(() => {
  // Why first: Windows refuses to remove a database file that is still open.
  for (const db of databases.splice(0)) {
    db.close()
  }
  for (const directory of directories.splice(0)) {
    // Why: Windows can hold a just-closed -wal/-shm file briefly (Defender, indexer); rmSync retries EPERM/EBUSY.
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})

function database(): OrchestrationDb {
  const directory = mkdtempSync(join(tmpdir(), 'orca-1338-takeover-'))
  directories.push(directory)
  const db = new OrchestrationDb(join(directory, 'orchestration.db'))
  databases.push(db)
  return db
}

describe('takeOverGameLeadRun (ORCA-1338)', () => {
  it("binds the outgoing lead's Run to the fresh lead's pane and ends the waits left on it", () => {
    const db = database()
    const run = db.createRun({
      objective: 'lead',
      coordinatorHandle: 'term_old',
      coordinatorPaneKey: OLD_PANE
    })
    const cancelled: string[] = []

    expect(
      takeOverGameLeadRun(db, (key) => cancelled.push(key), OLD_PANE, {
        handle: 'term_new',
        paneKey: NEW_PANE
      })
    ).toBe(run.id)
    expect(db.getCurrentRunForPane(NEW_PANE)?.id).toBe(run.id)
    expect(db.getCurrentRunForPane(NEW_PANE)?.coordinator_handle).toBe('term_new')
    expect(db.getCurrentRunForPane(OLD_PANE)).toBeUndefined()
    expect(cancelled).toEqual([`run:${run.id}`])
  })

  it('takes nothing when the outgoing pane coordinates no Run', () => {
    const db = database()
    const cancelled: string[] = []

    expect(
      takeOverGameLeadRun(db, (key) => cancelled.push(key), OLD_PANE, {
        handle: 'term_new',
        paneKey: NEW_PANE
      })
    ).toBeNull()
    expect(db.getCurrentRunForPane(NEW_PANE)).toBeUndefined()
    expect(cancelled).toEqual([])
  })
})

describe('GameLeads: a fresh lead takes over the outgoing lead Run (ORCA-1338)', () => {
  function rotating(live: string[]) {
    let lead = { handle: 'term_old', paneKey: 'pane-old' }
    const takeovers: unknown[][] = []
    const game = new GameLeads({
      projectOf: async (): Promise<GameBoardProject> => ({
        key: 'repo:a',
        isMember: false,
        memberTicket: null,
        lead
      }),
      isLive: (handle) => live.includes(handle),
      sessionOf: async () => null,
      takeOverRun: (...args) => {
        takeovers.push(args)
        return 'run_1'
      }
    })
    return {
      game,
      takeovers,
      become: (handle: string, paneKey: string) => {
        lead = { handle, paneKey }
      }
    }
  }

  it("binds the closed lead pane's Run to the fresh lead and says so", async () => {
    const live = ['term_old']
    const { game, takeovers, become } = rotating(live)
    await game.register({ project: 'cineco', label: 'Ana', claim: true })
    live.splice(0, 1, 'term_new')
    become('term_new', 'pane-new')

    await expect(
      game.register({ project: 'cineco', label: 'Ana', claim: true, fresh: true })
    ).resolves.toEqual({ registered: true, boundRun: 'run_1' })
    expect(takeovers).toEqual([['pane-old', { handle: 'term_new', paneKey: 'pane-new' }]])
  })

  it('takes over nothing without --fresh, or when the fresh lead is the same pane', async () => {
    const live = ['term_old']
    const { game, takeovers, become } = rotating(live)
    await game.register({ project: 'cineco', label: 'Ana', claim: true })
    await game.register({ project: 'cineco', label: 'Ana', claim: true, fresh: true })
    live.splice(0, 1, 'term_new')
    become('term_new', 'pane-new')

    await expect(game.register({ project: 'cineco', label: 'Ana', claim: true })).resolves.toEqual({
      registered: true
    })
    expect(takeovers).toEqual([])
  })
})

describe('GameLeads: a fresh lead whose roster pane names no Run takes the orphaned one (ORCA-1766)', () => {
  function staleRoster(orphanRun: string | null) {
    let lead = { handle: 'term_old', paneKey: 'pane-stale' }
    const orphanTakeovers: unknown[][] = []
    const game = new GameLeads({
      projectOf: async (): Promise<GameBoardProject> => ({
        key: 'repo:a',
        isMember: false,
        memberTicket: null,
        lead
      }),
      isLive: (handle) => handle === lead.handle,
      sessionOf: async () => null,
      takeOverRun: () => null,
      takeOverOrphanRun: async (...args) => {
        orphanTakeovers.push(args)
        return orphanRun
      }
    })
    return {
      game,
      orphanTakeovers,
      become: (handle: string, paneKey: string) => {
        lead = { handle, paneKey }
      }
    }
  }

  it("binds the project's Run whose lead is gone when the kept pane coordinates none", async () => {
    const { game, orphanTakeovers, become } = staleRoster('run_orphan')
    await game.register({ project: 'orca', label: 'Alfred', claim: true })
    become('term_new', 'pane-new')

    await expect(
      game.register({ project: 'orca', label: 'Alfred', claim: true, fresh: true })
    ).resolves.toEqual({ registered: true, boundRun: 'run_orphan' })
    expect(orphanTakeovers).toEqual([['repo:a', { handle: 'term_new', paneKey: 'pane-new' }]])
  })

  it('looks for no orphaned Run without --fresh', async () => {
    const { game, orphanTakeovers, become } = staleRoster('run_orphan')
    await game.register({ project: 'orca', label: 'Alfred', claim: true })
    become('term_new', 'pane-new')

    await expect(game.register({ project: 'orca', label: 'Alfred', claim: true })).resolves.toEqual(
      { registered: true }
    )
    expect(orphanTakeovers).toEqual([])
  })
})

describe('freshLeadRunOf (ORCA-1766)', () => {
  it("looks for the orphaned Run when the roster's pane is the caller's own", async () => {
    const orphanTakeovers: unknown[][] = []
    const takeovers: unknown[][] = []

    await expect(
      freshLeadRunOf(
        {
          takeOverRun: (...args) => {
            takeovers.push(args)
            return 'run_wrong'
          },
          takeOverOrphanRun: async (...args) => {
            orphanTakeovers.push(args)
            return 'run_orphan'
          }
        },
        'pane-new',
        'repo:a',
        'term_new',
        'pane-new'
      )
    ).resolves.toEqual({ boundRun: 'run_orphan' })
    expect(takeovers).toEqual([])
    expect(orphanTakeovers).toEqual([['repo:a', { handle: 'term_new', paneKey: 'pane-new' }]])
  })

  it('keeps the outgoing pane Run when the orphan takeover declines, and binds nothing without a caller pane', async () => {
    const orphan = async () => null

    await expect(
      freshLeadRunOf(
        { takeOverRun: () => 'run_kept', takeOverOrphanRun: orphan },
        'pane-old',
        'repo:a',
        'term_new',
        'pane-new'
      )
    ).resolves.toEqual({ boundRun: 'run_kept' })
    await expect(
      freshLeadRunOf({ takeOverOrphanRun: orphan }, null, 'repo:a', 'term_new', null)
    ).resolves.toEqual({})
  })
})

describe('freshLeadRunOf with an outgoing Run that has no member (ORCA-1766)', () => {
  it("takes the orphaned Run when the outgoing pane's Run was empty, and says so", async () => {
    const orphanTakeovers: unknown[][] = []

    await expect(
      freshLeadRunOf(
        {
          takeOverRun: () => 'run_empty',
          takeOverOrphanRun: async (...args) => {
            orphanTakeovers.push(args)
            return 'run_orphan'
          }
        },
        'pane-old',
        'repo:a',
        'term_new',
        'pane-new'
      )
    ).resolves.toEqual({ boundRun: 'run_orphan' })
    expect(orphanTakeovers).toEqual([['repo:a', { handle: 'term_new', paneKey: 'pane-new' }]])
  })
})
