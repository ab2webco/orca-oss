import { useState } from 'react'
import { useAppStore } from '@/store'
import { callRuntimeRpc, type RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { gameInboxTargetOf } from '@/components/game-inbox/game-owner-questions-client'
import {
  runGameSteer,
  type GameSteerOutcome,
  type GameSteerRequest,
  type GameSteerState,
  type GameSteerSubject
} from '../../../../shared/orchestrator-game-steer'
import type { TeamCondition, TeamMemberCard } from '../../../../shared/team-panel-model-types'

const STEER_TIMEOUT_MS = 15_000
const CLIENT = { id: 'team-panel', type: 'desktop' as const }

const STATE_OF_CONDITION: Partial<Record<TeamCondition, GameSteerState>> = {
  working: 'working',
  waiting: 'waiting',
  idle: 'idle',
  limited: 'limited'
}

type SteerCard = Pick<
  TeamMemberCard,
  'condition' | 'agentType' | 'terminalHandle' | 'host' | 'found'
>

/** The card's member as the shared steering core reads it (the CLI reads the same from its fleet row). */
export function teamSteerSubjectOf(card: SteerCard): GameSteerSubject {
  return {
    // Why gone for a found session: it is not a member of the lead's Run, as `game say` refuses it.
    state: card.found ? 'gone' : (STATE_OF_CONDITION[card.condition] ?? 'gone'),
    agentType: card.agentType,
    terminalHandle: card.terminalHandle
  }
}

/** The runtime holding the member's pane: its paired host's, else the one this window reads. */
export function teamSteerTargetOf(
  card: Pick<TeamMemberCard, 'host'>,
  activeHostId: string | null | undefined
): RuntimeClientTarget | null {
  if (card.host.kind === 'remote') {
    return card.host.environmentId && card.host.reachable
      ? { kind: 'environment', environmentId: card.host.environmentId }
      : null
  }
  return gameInboxTargetOf(activeHostId)
}

/** Runs `game say`, `interrupt` or `model` on the card's member; null when its host is out of reach. */
export function useTeamMemberSteer(card: SteerCard): {
  run: ((request: GameSteerRequest) => Promise<GameSteerOutcome>) | null
  pending: GameSteerRequest['verb'] | null
} {
  const activeHostId = useAppStore((state) => state.activeWorkspaceExecutionHostId)
  const [pending, setPending] = useState<GameSteerRequest['verb'] | null>(null)
  const target = teamSteerTargetOf(card, activeHostId)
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
