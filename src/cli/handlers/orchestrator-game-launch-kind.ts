import { RuntimeClientError } from '../runtime-client'
import { getRepeatedStringFlag } from '../flags'
import {
  gameKindEffortPlanOf,
  parseGameEffortPlan,
  type GameEffortPlan
} from '../../shared/orchestrator-game-effort-plan'
import {
  gameKindLaunchOf,
  gameLaunchChosenByOf,
  type GameLaunchChosenBy,
  type GameTicketKind
} from '../../shared/orchestrator-game-ticket-kind'
import {
  ORCHESTRATION_WORKER_LAUNCH_CHOSEN_BY_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY
} from '../../shared/protocol-version'

/**
 * The worker-start model a Claude member gets from its ticket's kind when no flag or orca.yaml
 * chose one, so it never falls back to the account default (ORCA-851). Nothing on a runtime that
 * would pin it, which would lock a router (Jev) out of the member.
 */
export function gameKindLaunchParamsOf(
  choice: { agent: string; model?: string },
  typed: { kind?: GameTicketKind },
  title: string,
  capabilities: readonly string[]
): { model?: string; effort?: string; modelChosenBy?: GameLaunchChosenBy } {
  if (
    choice.agent !== 'claude' ||
    choice.model !== undefined ||
    !capabilities.includes(ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY) ||
    !capabilities.includes(ORCHESTRATION_WORKER_LAUNCH_CHOSEN_BY_RUNTIME_CAPABILITY)
  ) {
    return {}
  }
  const chosenBy = gameLaunchChosenByOf(typed.kind ?? null, title)
  const { model, effort } = gameKindLaunchOf(chosenBy.kind)
  return { model, effort, modelChosenBy: chosenBy }
}

/**
 * The kind's default effort plan every Claude member starts with (ORCA-1242), a pinned one too on
 * its pinned model, which the steward's pin rule keeps (ORCA-1603). Other agents take no plan.
 */
export function gameKindEffortPlanSeedOf(
  agent: string,
  model: { model?: string; modelChosenBy?: GameLaunchChosenBy },
  typed: { kind?: GameTicketKind },
  title: string,
  leadPlan?: GameEffortPlan
): { effortPlan?: GameEffortPlan } {
  if (agent !== 'claude') {
    if (leadPlan) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--phase plans a Claude member's model and effort; a ${agent} member takes no plan.`
      )
    }
    return {}
  }
  if (leadPlan) {
    return { effortPlan: leadPlan }
  }
  const kind = model.modelChosenBy?.kind ?? gameLaunchChosenByOf(typed.kind ?? null, title).kind
  return { effortPlan: gameKindEffortPlanOf(kind, model.modelChosenBy ? undefined : model.model) }
}

/** A member's worker-start model: the flag or orca.yaml choice, else its ticket kind's default. */
export function gameMemberModelParamsOf(
  choice: { agent: string; model?: string; effort?: string },
  typed: { kind?: GameTicketKind },
  title: string,
  capabilities: readonly string[]
): { model?: string; effort?: string; modelChosenBy?: GameLaunchChosenBy } {
  if (!choice.model) {
    return gameKindLaunchParamsOf(choice, typed, title, capabilities)
  }
  if (!capabilities.includes(ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY)) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'The connected Orca Lab runtime cannot pick a member model. Update or restart Orca Lab.'
    )
  }
  return { model: choice.model, effort: choice.effort }
}

/** The lead's own plan from `game launch --phase name:model:effort:why`, in order (ORCA-1603). */
export function gameLaunchLeadPlanOf(
  flags: Map<string, string | boolean>
): GameEffortPlan | undefined {
  const values = getRepeatedStringFlag(flags, 'phase')
  if (values.length === 0) {
    return undefined
  }
  const parsed = parseGameEffortPlan(values)
  if (!parsed.ok) {
    throw new RuntimeClientError('invalid_argument', parsed.error)
  }
  return parsed.plan
}
