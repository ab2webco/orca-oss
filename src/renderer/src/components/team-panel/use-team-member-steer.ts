import { useState } from 'react'
import { callRuntimeRpc, type RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { useTeamPanelTarget } from './use-team-panel-model'
import {
  gameSteerStateOfPhase,
  runGameSteer,
  type GameSteerOutcome,
  type GameSteerRequest,
  type GameSteerSubject
} from '../../../../shared/orchestrator-game-steer'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'

const STEER_TIMEOUT_MS = 15_000
const CLIENT = { id: 'team-panel', type: 'desktop' as const }

type SteerCard = Pick<TeamMemberCard, 'phase' | 'agentType' | 'terminalHandle' | 'host' | 'found'>

/** The card's member as the shared steering core reads it (the CLI reads the same from its fleet row). */
export function teamSteerSubjectOf(card: SteerCard): GameSteerSubject {
  return {
    // Why gone for a found session: it is not a member of the lead's Run, as `game say` refuses it.
    state: card.found ? 'gone' : gameSteerStateOfPhase(card.phase),
    agentType: card.agentType,
    terminalHandle: card.terminalHandle
  }
}

/**
 * The runtime holding the member's pane: its paired host's, else the Team's own host, since a
 * local card is local to the host game.state was read from, not to the workspace in focus.
 */
export function teamSteerTargetOf(
  card: Pick<TeamMemberCard, 'host'>,
  teamTarget: RuntimeClientTarget | null
): RuntimeClientTarget | null {
  if (card.host.kind === 'remote') {
    return card.host.environmentId && card.host.reachable
      ? { kind: 'environment', environmentId: card.host.environmentId }
      : null
  }
  return teamTarget
}

/** Runs `game say`, `interrupt` or `model` on the card's member; null when its host is out of reach. */
export function useTeamMemberSteer(card: SteerCard): {
  run: ((request: GameSteerRequest) => Promise<GameSteerOutcome>) | null
  pending: GameSteerRequest['verb'] | null
} {
  const teamTarget = useTeamPanelTarget()
  const [pending, setPending] = useState<GameSteerRequest['verb'] | null>(null)
  const target = teamSteerTargetOf(card, teamTarget)
  const subject = teamSteerSubjectOf(card)
  const run = async (request: GameSteerRequest): Promise<GameSteerOutcome> => {
    if (!target) {
      return { verb: request.verb, done: false, reason: 'no-terminal' }
    }
    setPending(request.verb)
    try {
      return await runGameSteer(
        <T>(method: string, params: Record<string, unknown>) =>
          callRuntimeRpc<T>(target, method, params, { timeoutMs: STEER_TIMEOUT_MS }),
        subject,
        request,
        CLIENT
      )
    } finally {
      setPending(null)
    }
  }
  return { run: target ? run : null, pending }
}
