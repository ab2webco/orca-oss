import { describe, expect, it } from 'vitest'
import { GameLeads, type GameLeadSession } from './orchestrator-game-leads'
import type { GameBoardProject } from './orchestrator-game-board'
import type { GameLeadRecord } from './orchestrator-game-lead-roster'

const SESSION: GameLeadSession = {
  sessionId: 'sess-1',
  agentArgs: null,
  worktreeId: 'wt-lead',
  accountId: null
}

const projectOf = (handle: string | undefined): GameBoardProject => ({
  key: 'repo:a',
  isMember: false,
  memberTicket: null,
  lead: handle ? { handle, paneKey: `pane-${handle}` } : null
})

/** One registered lead `term_a` of repo:a; `live` and `pane` say what its terminal shows now. */
async function retiring(args: {
  live?: boolean
  pane?: 'running' | 'shell' | 'starting'
  conversationPanes?: string[]
}) {
  const stored = new Map<string, GameLeadSession>()
  let kept: GameLeadRecord[] = []
  const live = new Set<string>(['term_a'])
  const game = new GameLeads({
    projectOf: async (caller) => projectOf(caller.terminalHandle),
    isLive: (handle) => live.has(handle),
    isRunning: async () => true,
    sessions: {
      read: async (key) => stored.get(key) ?? null,
      write: async (key, session) => void stored.set(key, session),
      clear: async (key) => void stored.delete(key)
    },
    sessionOf: async () => SESSION,
    panesOfConversation: async () => args.conversationPanes ?? [],
    roster: {
      read: async () => kept,
      write: async (records) => {
        kept = records
      }
    },
    paneOf: (handle) => `pane-${handle}`,
    paneState: async () => args.pane ?? 'shell'
  })
  await game.register({
    terminalHandle: 'term_a',
    project: 'orca-oss',
    label: 'Run home',
    claim: true
  })
  if (args.live === false) {
    live.delete('term_a')
  }
  return { game, stored, roster: () => kept }
}

// Why (ORCA-1479): nothing retired a lead, so its kept conversation and record came back forever.
describe('GameLeads.retire', () => {
  it('forgets a gone lead by its label: record, kept conversation and listing', async () => {
    const { game, stored, roster } = await retiring({ live: false })
    expect(stored.size).toBe(1)

    await expect(game.retire({ lead: 'Run home' })).resolves.toEqual({
      retired: true,
      project: 'orca-oss',
      label: 'Run home',
      handle: 'term_a',
      paneKey: 'pane-term_a'
    })
    expect(stored.size).toBe(0)
    expect(roster()).toEqual([])
    await expect(game.storedLeadOf({ worktreeId: 'wt-2' })).resolves.toBeNull()
    expect((await game.list()).leads).toEqual([])
  })

  it('retires a lead whose pane only cannot be read, as over an SSH relay that is down', async () => {
    const { game } = await retiring({ pane: 'starting' })
    expect((await game.list()).leads.map((one) => one.handle)).toEqual(['term_a'])

    await expect(game.retire({ lead: 'term_a' })).resolves.toMatchObject({ retired: true })
    expect((await game.list()).leads).toEqual([])
  })

  it("refuses while the lead's agent runs in its pane, and keeps everything", async () => {
    const { game, stored, roster } = await retiring({ pane: 'running' })

    await expect(game.retire({ lead: 'orca-oss' })).resolves.toEqual({
      retired: false,
      reason: 'running',
      handle: 'term_a'
    })
    expect(stored.size).toBe(1)
    expect(roster()).toHaveLength(1)
    expect((await game.list()).leads.map((one) => one.handle)).toEqual(['term_a'])
  })

  it('refuses while its kept conversation runs in another live pane', async () => {
    const { game, stored } = await retiring({ live: false, conversationPanes: ['term_b'] })

    await expect(game.retire({ lead: 'Run home' })).resolves.toEqual({
      retired: false,
      reason: 'running',
      handle: 'term_b'
    })
    expect(stored.size).toBe(1)
  })

  it("discards the project's kept conversation by worktree, as the + menu's Retire does", async () => {
    const { game, stored } = await retiring({ live: false })

    await expect(game.retire({ worktreeId: 'wt-2' })).resolves.toMatchObject({ retired: true })
    expect(stored.size).toBe(0)
  })

  it('names no lead it does not know', async () => {
    const { game, stored } = await retiring({ live: false })

    await expect(game.retire({ lead: 'Someone else' })).resolves.toEqual({
      retired: false,
      reason: 'not_found'
    })
    expect(stored.size).toBe(1)
  })
})

// Why: after a restart a kept lead waits for its pane to reattach, SSH later still, with no handle yet.
describe('GameLeads.retire right after a restart', () => {
  it('refuses a lead still being restored, and keeps its record and conversation', async () => {
    const record: GameLeadRecord = {
      projectKey: 'repo:a',
      project: 'orca-oss',
      paneKey: 'pane-term_a',
      label: 'Run home',
      at: '2026-11-29T00:00:00.000Z',
      sessionId: 'sess-1'
    }
    let kept: GameLeadRecord[] = [record]
    const stored = new Map([['repo:a', SESSION]])
    const game = new GameLeads({
      projectOf: async () => projectOf(undefined),
      isLive: () => false,
      sessions: {
        read: async (key) => stored.get(key) ?? null,
        write: async () => undefined,
        clear: async (key) => void stored.delete(key)
      },
      panesOfConversation: async () => [],
      roster: { read: async () => kept, write: async (records) => void (kept = records) },
      handleOfPane: () => null,
      paneState: async () => 'shell'
    })

    await expect(game.retire({ lead: 'Run home' })).resolves.toEqual({
      retired: false,
      reason: 'restoring'
    })
    expect(stored.size).toBe(1)
    expect(kept).toEqual([record])
  })
})
