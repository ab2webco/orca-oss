import { describe, expect, it } from 'vitest'
import { gameLeadTeamCountsOf, parseGameLeadTeams } from './orchestrator-game-lead-teams'

const row = (paneKey: string, parentPaneKey: string | null, state = 'working' as const) => ({
  paneKey,
  parentPaneKey,
  state
})

describe('gameLeadTeamCountsOf', () => {
  it('counts the members a lead launched in other worktrees, by state', () => {
    const teams = gameLeadTeamCountsOf(
      [{ handle: 'term_lead', paneKey: 'lead:1' }],
      [
        { worktreeId: 'w-lead', agents: [row('lead:1', null)] },
        { worktreeId: 'w-a', agents: [row('a:1', 'lead:1')] },
        {
          worktreeId: 'w-b',
          agents: [{ paneKey: 'b:1', parentPaneKey: 'lead:1', state: 'waiting' }]
        },
        { worktreeId: 'w-c', agents: [{ paneKey: 'c:1', parentPaneKey: 'lead:1', state: 'done' }] },
        { worktreeId: 'w-x', agents: [row('x:1', 'other:1')] }
      ]
    )

    expect(teams).toEqual([
      { handle: 'term_lead', paneKey: 'lead:1', members: 3, working: 1, waiting: 1 }
    ])
  })

  it("never counts the lead's own subagents in its git worktree", () => {
    const teams = gameLeadTeamCountsOf(
      [{ handle: 'term_lead', paneKey: 'lead:1' }],
      [{ worktreeId: 'w-lead', agents: [row('lead:1', null), row('lead:sub', 'lead:1')] }]
    )

    expect(teams[0]).toMatchObject({ members: 0, working: 0 })
  })

  it('counts members beside the lead in a folder, which has no worktree per agent', () => {
    const teams = gameLeadTeamCountsOf(
      [{ handle: 'term_lead', paneKey: 'lead:1' }],
      [
        {
          worktreeId: 'folder',
          workspaceKind: 'folder-workspace',
          agents: [row('lead:1', null), row('m:1', 'lead:1')]
        }
      ]
    )

    expect(teams[0]).toMatchObject({ members: 1, working: 1 })
  })

  it('skips a lead the host has not placed in a pane', () => {
    expect(gameLeadTeamCountsOf([{ handle: 'term_lead' }], [])).toEqual([])
  })
})

describe('parseGameLeadTeams', () => {
  it('keeps well-formed teams and zeroes a bad count', () => {
    expect(
      parseGameLeadTeams({
        teams: [
          { handle: 'h', paneKey: 'p', members: 2, working: 1, waiting: -1 },
          { handle: 'no-pane' },
          null
        ]
      })
    ).toEqual([{ handle: 'h', paneKey: 'p', members: 2, working: 1, waiting: 0 }])
  })

  it('reads nothing from an answer with no list', () => {
    expect(parseGameLeadTeams(null)).toEqual([])
    expect(parseGameLeadTeams({ teams: 'x' })).toEqual([])
  })
})
