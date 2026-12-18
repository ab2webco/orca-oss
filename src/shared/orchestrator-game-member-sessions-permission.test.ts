import { describe, expect, it } from 'vitest'
import {
  hasUnreadableMemberPermission,
  mergeGameMemberSession,
  parseGameMemberSessionsFile,
  serializeGameMemberSessions,
  type GameMemberSession
} from './orchestrator-game-member-sessions'

const member = (extra: Partial<GameMemberSession> = {}): GameMemberSession => ({
  ticket: 'ORCA-1-REVIEW',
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
  launchedAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
  ...extra
})

const NOW = '2026-12-17T11:00:00.000Z'

describe("a member's permission on disk (ORCA-1670)", () => {
  it('round-trips with the member', () => {
    const members = [member({ permission: 'no-push', mcpGrant: ['plane'] })]

    expect(parseGameMemberSessionsFile(serializeGameMemberSessions(members))).toEqual({
      ok: true,
      members
    })
  })

  it('sets, keeps and drops it, and leaves the MCP grant alone', () => {
    const set = mergeGameMemberSession(
      [member({ mcpGrant: ['plane'] })],
      { ticket: 'ORCA-1-REVIEW', permission: 'no-push' },
      NOW
    )
    expect(set[0]).toMatchObject({ permission: 'no-push', mcpGrant: ['plane'] })

    const same = mergeGameMemberSession(
      set,
      { ticket: 'ORCA-1-REVIEW', permission: 'no-push' },
      NOW
    )
    expect(same).toBe(set)
    const untouched = mergeGameMemberSession(
      set,
      { ticket: 'ORCA-1-REVIEW', lastState: 'working' },
      NOW
    )
    expect(untouched[0]?.permission).toBe('no-push')

    const dropped = mergeGameMemberSession(set, { ticket: 'ORCA-1-REVIEW', permission: null }, NOW)
    expect(dropped[0]).not.toHaveProperty('permission')
    expect(dropped[0]?.mcpGrant).toEqual(['plane'])
  })

  it('adds a new member with its permission', () => {
    const added = mergeGameMemberSession(
      [],
      { ticket: 'orca-1-review', runId: 'run_1', taskId: 'task_1', permission: 'no-push' },
      NOW
    )

    expect(added[0]).toMatchObject({ ticket: 'ORCA-1-REVIEW', permission: 'no-push' })
  })

  it('keeps a value it cannot read as unknown bytes and says so, never as no permission', () => {
    const text = JSON.stringify({
      version: 1,
      members: [{ ...member(), permission: 'read-only' }]
    })
    const read = parseGameMemberSessionsFile(text)
    if (!read.ok) {
      throw new Error(read.reason)
    }

    expect(read.members[0]).not.toHaveProperty('permission')
    expect(hasUnreadableMemberPermission(read.kept, 'orca-1-review')).toBe(true)
    expect(
      JSON.parse(serializeGameMemberSessions(read.members, read.kept)).members[0].permission
    ).toBe('read-only')
  })
})
