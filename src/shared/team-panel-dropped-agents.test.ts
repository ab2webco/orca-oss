import { describe, expect, it } from 'vitest'
import type { GameAgent, OrchestratorGameState } from './orchestrator-game-state'
import { teamDroppedAgentsOf } from './team-panel-dropped-agents'

const agent = (overrides: Partial<GameAgent>): GameAgent =>
  ({ paneKey: 'tab-5:one', isLeader: false, displayName: null, ...overrides }) as GameAgent

const stateOf = (
  droppedAgents: GameAgent[] | undefined
): Pick<OrchestratorGameState, 'droppedAgents'> => ({ droppedAgents })

describe('teamDroppedAgentsOf (ORCA-1485)', () => {
  it('names a dropped session as game adopt takes it, with its ticket, host and branch', () => {
    const rows = teamDroppedAgentsOf(
      stateOf([
        agent({
          displayName: 'Merlin',
          workItem: {
            identifier: 'orca-77',
            title: 'Drop by session',
            url: '',
            statusGroup: 'started'
          } as unknown as GameAgent['workItem'],
          worktree: { id: 'wt-77', branch: 'refs/heads/fab/orca-77' } as GameAgent['worktree'],
          remote: { host: 'm1', environmentId: 'env-m1', stateKnown: false } as GameAgent['remote']
        })
      ])
    )

    expect(rows).toEqual([
      {
        paneKey: 'tab-5:one',
        name: 'Merlin',
        ticket: 'ORCA-77',
        host: { kind: 'remote', name: 'm1', environmentId: 'env-m1', reachable: false },
        branch: 'fab/orca-77'
      }
    ])
  })

  it('names an unnamed session by the ticket in its branch, and a folder member has no branch', () => {
    const rows = teamDroppedAgentsOf(
      stateOf([
        agent({ worktree: { id: 'wt-78', branch: 'fab/orca-78-x' } as GameAgent['worktree'] }),
        agent({ paneKey: 'tab-6:two' })
      ])
    )

    expect(rows.map(({ name, ticket, host, branch }) => ({ name, ticket, host, branch }))).toEqual([
      { name: 'ORCA-78', ticket: 'ORCA-78', host: { kind: 'local' }, branch: 'fab/orca-78-x' },
      { name: 'tab-6:two', ticket: null, host: { kind: 'local' }, branch: null }
    ])
  })

  it('lists none from a host older than dropped agents', () => {
    expect(teamDroppedAgentsOf(stateOf(undefined))).toEqual([])
  })
})
