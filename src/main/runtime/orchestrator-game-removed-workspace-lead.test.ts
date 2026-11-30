import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))

import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import type { GameLeadSession } from './orchestrator-game-lead-types'
import type { GameLeadSessions } from './orchestrator-game-lead-sessions'

const REPOS = [
  { id: 'repo-lead', path: '/w/lead' },
  { id: 'repo-ssh', path: '/home/me/app', connectionId: 'ssh-box' },
  { id: 'repo-other', path: '/w/other' }
]

const kept = (worktreeId: string): GameLeadSession => ({
  sessionId: `sess-${worktreeId}`,
  agentArgs: null,
  worktreeId,
  accountId: null
})

function setup(): { runtime: OrcaRuntimeService; leads: GameLeadSessions; db: OrchestrationDb } {
  const runtime = new OrcaRuntimeService(null)
  // Why the casts: the store is private, and a desktop delete reaches it only through removal.
  const internals = runtime as unknown as { store: unknown; gameLeadSessions: GameLeadSessions }
  internals.store = {
    getRepos: () => REPOS,
    getRepo: (id: string) => REPOS.find((one) => one.id === id)
  }
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  return { runtime, leads: internals.gameLeadSessions, db }
}

// Why (ORCA-1479): the + menu kept offering Reopen team for a lead whose workspace was deleted.
describe("deleting a workspace discards its lead's kept conversation", () => {
  let db: OrchestrationDb | null = null

  beforeEach(() => {
    userData.dir = mkdtempSync(join(tmpdir(), 'orca-removed-workspace-lead-'))
  })

  afterEach(() => {
    db?.close()
    db = null
    rmSync(userData.dir, { recursive: true, force: true })
  })

  it("a deleted folder workspace discards the lead that ran in it, not another project's", async () => {
    const { runtime, leads, db: one } = setup()
    db = one
    await leads.write('repo:repo-lead', kept('folder:fw-1'))
    await leads.write('repo:repo-other', kept('repo-other::/w/other'))

    const retired = await runtime.retireGameWorkspace({ worktreeId: 'folder:fw-1' })

    expect(retired.leads).toEqual(['repo:repo-lead'])
    expect(await leads.read('repo:repo-lead')).toBeNull()
    expect(await leads.read('repo:repo-other')).toEqual(kept('repo-other::/w/other'))
  })

  it("a deleted SSH worktree discards its lead; another worktree's lead of the repo stays", async () => {
    const { runtime, leads, db: one } = setup()
    db = one
    await leads.write('repo:repo-ssh', kept('repo-ssh::/home/me/app-lead'))

    await runtime.retireGameWorkspace({ worktreeId: 'repo-ssh::/home/me/app-other' })
    expect(await leads.read('repo:repo-ssh')).toEqual(kept('repo-ssh::/home/me/app-lead'))

    const retired = await runtime.retireGameWorkspace({ worktreeId: 'repo-ssh::/home/me/app-lead' })
    expect(retired.leads).toEqual(['repo:repo-ssh'])
    expect(await leads.read('repo:repo-ssh')).toBeNull()
  })

  it("a removed SSH repo empties its own project's kept lead", async () => {
    const { runtime, leads, db: one } = setup()
    db = one
    await leads.write('repo:repo-ssh', kept('repo-ssh::/home/me/app'))

    const retired = await runtime.retireGameWorkspace({ repoId: 'repo-ssh' })

    expect(retired.leads).toEqual(['repo:repo-ssh'])
    expect(await leads.read('repo:repo-ssh')).toBeNull()
  })
})
