import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GameLeadCompactionLog } from './orchestrator-game-lead-compactions'
import { buildOrchestratorGameState } from './orchestrator-game-state-builder'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function logFile(): string {
  const directory = mkdtempSync(join(tmpdir(), 'orca-1338-compactions-'))
  directories.push(directory)
  return join(directory, 'lead-compactions.json')
}

function clock(): { now: () => Date; tick: () => void } {
  let at = Date.parse('2026-12-03T10:00:00.000Z')
  return { now: () => new Date(at), tick: () => (at += 60_000) }
}

describe('GameLeadCompactionLog (ORCA-1338)', () => {
  it('reads unknown, never 0, for a pane whose PostCompact never reached this host', () => {
    const log = new GameLeadCompactionLog({ filePath: logFile() })

    expect(log.of('tab-1:lead', 'session-a')).toBeNull()
    expect(log.of('tab-1:lead', null)).toBeNull()
  })

  it("counts each compaction of the pane's conversation, and a new conversation counts apart", async () => {
    const time = clock()
    const log = new GameLeadCompactionLog({ filePath: logFile(), now: time.now })

    await log.record({ paneKey: 'tab-1:lead', sessionId: 'session-a' })
    time.tick()
    await log.record({ paneKey: 'tab-1:lead', sessionId: 'session-a' })

    expect(log.of('tab-1:lead', 'session-a')).toEqual({
      sessionId: 'session-a',
      count: 2,
      lastAt: '2026-12-03T10:01:00.000Z'
    })
    // Why null: the pane now runs a conversation this host never saw compact.
    expect(log.of('tab-1:lead', 'session-b')).toBeNull()

    time.tick()
    await log.record({ paneKey: 'tab-1:lead', sessionId: 'session-b' })
    expect(log.of('tab-1:lead', 'session-b')?.count).toBe(1)
    expect(log.of('tab-1:lead', null)?.sessionId).toBe('session-b')
    expect(log.of('tab-1:lead', 'session-a')?.count).toBe(2)
    expect(log.of('tab-2:other', null)).toBeNull()
  })

  it('keeps the count across an app restart, and reads a damaged file as unknown', async () => {
    const filePath = logFile()
    const time = clock()
    await new GameLeadCompactionLog({ filePath, now: time.now }).record({
      paneKey: 'tab-1:lead',
      sessionId: 'session-a'
    })

    expect(new GameLeadCompactionLog({ filePath }).of('tab-1:lead', 'session-a')?.count).toBe(1)

    writeFileSync(filePath, '{not json')
    expect(new GameLeadCompactionLog({ filePath }).of('tab-1:lead', 'session-a')).toBeNull()
  })
})

describe('game state names the lead compactions (ORCA-1338)', () => {
  const row = {
    state: 'working' as const,
    agentType: 'claude',
    displayName: null,
    taskTitle: null,
    toolName: null
  }
  const none = async () => null
  const input = {
    settings: undefined,
    worktree: null,
    agents: [{ ...row, paneKey: 'tab-1:lead' }],
    leaderPaneKey: 'tab-1:lead',
    readReview: none,
    readPlane: none,
    readLinear: none
  }

  it("carries the lead pane's count, null when unknown, and nothing for a member", async () => {
    const counted = { sessionId: 'session-a', count: 2, lastAt: '2026-12-03T10:01:00.000Z' }
    const asked: string[] = []

    const lead = await buildOrchestratorGameState({
      ...input,
      leadCompactionsOf: (paneKey) => {
        asked.push(paneKey)
        return counted
      }
    })
    const unknown = await buildOrchestratorGameState({ ...input, leadCompactionsOf: () => null })
    const member = await buildOrchestratorGameState({
      ...input,
      callerRole: 'member',
      leadCompactionsOf: () => counted
    })
    const olderWiring = await buildOrchestratorGameState(input)

    expect(asked).toEqual(['tab-1:lead'])
    expect(lead.leadCompactions).toEqual(counted)
    expect(unknown.leadCompactions).toBeNull()
    expect('leadCompactions' in member).toBe(false)
    expect('leadCompactions' in olderWiring).toBe(false)
  })
})
