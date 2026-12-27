import { describe, expect, it } from 'vitest'
import { gameLeadTeamCountsOf, parseGameLeadTeams } from './orchestrator-game-lead-teams'

const row = (
  paneKey: string,
  parentPaneKey: string | null,
  state: 'working' | 'waiting' = 'working'
) => ({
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

  // ORCA-1783: a member dispatched beside its lead read 0 here while game.state listed it.
  it("counts members beside the lead in its own git worktree or folder, never the lead's row", () => {
    const teams = gameLeadTeamCountsOf(
      [{ handle: 'term_lead', paneKey: 'lead:1' }],
      [
        { worktreeId: 'w-lead', agents: [row('lead:1', 'lead:1'), row('m:1', 'lead:1')] },
        { worktreeId: 'folder', agents: [row('m:2', 'lead:1')] }
      ]
    )

    expect(teams[0]).toMatchObject({ members: 2, working: 2 })
  })

  // ORCA-1783: a restored row counts as its member's row reads it: a prompt still waits, a turn may have ended.
  it('counts a restored waiting member as waiting, and a restored working one as not working', () => {
    const teams = gameLeadTeamCountsOf(
      [{ handle: 'term_lead', paneKey: 'lead:1' }],
      [
        {
          worktreeId: 'w-m',
          agents: [
            { ...row('m:1', 'lead:1', 'waiting'), restoredUnconfirmed: true },
            { ...row('m:2', 'lead:1'), restoredUnconfirmed: true }
          ]
        }
      ]
    )

    expect(teams[0]).toMatchObject({ members: 2, working: 0, waiting: 1 })
  })

  // ORCA-1783 (R3): the host counts a restored prompt as its member's row reads it once its PTY is gone.
  it('does not count a restored waiting member whose PTY its host knows is gone', () => {
    const teams = gameLeadTeamCountsOf(
      [{ handle: 'term_lead', paneKey: 'lead:1' }],
      [
        {
          worktreeId: 'w-m',
          agents: [
            { ...row('m:1', 'lead:1', 'waiting'), restoredUnconfirmed: true, noLiveTerminal: true },
            { ...row('m:2', 'lead:1', 'waiting'), restoredUnconfirmed: true }
          ]
        }
      ]
    )

    expect(teams[0]).toMatchObject({ members: 2, working: 0, waiting: 1 })
  })

  // ORCA-1783: another project's lead read "35 min", its start, while it ran a turn every minute.
  it("carries when the lead's own pane last changed state, for its row's age", () => {
    const teams = gameLeadTeamCountsOf(
      [{ handle: 'term_lead', paneKey: 'lead:1' }],
      [
        {
          worktreeId: 'w-lead',
          agents: [{ paneKey: 'lead:1', parentPaneKey: null, state: 'done', stateStartedAt: 9_000 }]
        }
      ]
    )

    expect(teams[0]?.stateSince).toBe(9_000)
    expect(parseGameLeadTeams({ teams })[0]?.stateSince).toBe(9_000)
    expect(
      parseGameLeadTeams({ teams: [{ ...teams[0], stateSince: 'soon' }] })[0]
    ).not.toHaveProperty('stateSince')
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
