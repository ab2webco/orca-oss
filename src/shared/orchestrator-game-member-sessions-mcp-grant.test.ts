import { describe, expect, it } from 'vitest'
import {
  mergeGameMemberSession,
  parseGameMemberSessionsFile,
  serializeGameMemberSessions,
  type GameMemberSession
} from './orchestrator-game-member-sessions'

const member = (extra: Partial<GameMemberSession> = {}): GameMemberSession => ({
  ticket: 'ORCA-1',
  name: null,
  runId: 'run_1',
  taskId: 'task_1',
  dispatchId: null,
  worktreeId: null,
  branch: null,
  agent: 'claude',
  accountId: null,
  account: null,
  sessionId: null,
  lastState: null,
  launchedAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
  ...extra
})

const NOW = '2026-12-10T11:00:00.000Z'

describe("a member's MCP grant on disk (ORCA-1669)", () => {
  it('round-trips with the member, an empty grant (no servers) included', () => {
    for (const mcpGrant of [['plane', 'tambora'], []]) {
      const members = [member({ mcpGrant })]
      expect(parseGameMemberSessionsFile(serializeGameMemberSessions(members))).toEqual({
        ok: true,
        members
      })
    }
  })

  it('keeps a grant it cannot read as unknown bytes, never as a wider grant', () => {
    const text = JSON.stringify({
      version: 1,
      members: [{ ...member(), mcpGrant: [{ name: 'plane' }] }]
    })
    const read = parseGameMemberSessionsFile(text)
    if (!read.ok) {
      throw new Error(read.reason)
    }
    expect(read.members[0]).not.toHaveProperty('mcpGrant')
    expect(
      JSON.parse(serializeGameMemberSessions(read.members, read.kept)).members[0].mcpGrant
    ).toEqual([{ name: 'plane' }])
  })

  it('sets, replaces and drops a grant, and leaves it alone when a patch names none', () => {
    const granted = mergeGameMemberSession(
      [member()],
      { ticket: 'ORCA-1', mcpGrant: ['plane'] },
      NOW
    )
    expect(granted[0]?.mcpGrant).toEqual(['plane'])

    const same = mergeGameMemberSession(granted, { ticket: 'ORCA-1', mcpGrant: ['plane'] }, NOW)
    expect(same).toBe(granted)
    const untouched = mergeGameMemberSession(
      granted,
      { ticket: 'ORCA-1', lastState: 'working' },
      NOW
    )
    expect(untouched[0]?.mcpGrant).toEqual(['plane'])

    const none = mergeGameMemberSession(granted, { ticket: 'ORCA-1', mcpGrant: [] }, NOW)
    expect(none[0]?.mcpGrant).toEqual([])
    const dropped = mergeGameMemberSession(none, { ticket: 'ORCA-1', mcpGrant: null }, NOW)
    expect(dropped[0]).not.toHaveProperty('mcpGrant')
  })
})
