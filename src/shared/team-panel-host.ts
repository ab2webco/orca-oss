import type { GameAgent } from './orchestrator-game-state'
import type { TeamHost } from './team-panel-model-types'

/** Where an agent of game.state runs, as a Team card names it. */
export const teamHostOf = (agent: Pick<GameAgent, 'remote'>): TeamHost =>
  agent.remote
    ? {
        kind: 'remote',
        name: agent.remote.host,
        environmentId: agent.remote.environmentId ?? null,
        reachable: agent.remote.stateKnown
      }
    : { kind: 'local' }
