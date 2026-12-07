import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { RuntimeStatus } from '../../../../shared/runtime-types'
import type { GameEffortPlan } from '../../../../shared/orchestrator-game-effort-plan'
import { ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_PUSH_RUNTIME_CAPABILITY } from '../../../../shared/protocol-version'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { FederatedDispatchRow } from '../../orchestration/types'
import { defineMethod, type RpcMethod } from '../core'
import { requiredString } from '../schemas'
import { requireHomeAttachment } from './orchestration-federation-control'
import { resolvePinnedFederatedServer } from './orchestration-worker-observation'
import { OptionalCarriedGameEffortPlan } from './orchestration-worker-start-schema'

/** Where a plan the lead wrote for a remote member landed (ORCA-1603). */
export type GameEffortPlanHostNote = {
  host: string
  carried: 'sent' | 'older-host' | 'unreachable'
}

// Why its own method: a paired host's member reads its plan on that host, so a later plan must reach it.
export const ORCHESTRATION_FEDERATION_EFFORT_PLAN_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'orchestration.federationEffortPlan',
    params: z.object({
      dispatchId: requiredString('Missing Dispatch ID'),
      gameEffortPlan: OptionalCarriedGameEffortPlan.unwrap()
    }),
    handler: (params, { runtime, authenticatedCallerFingerprint }) => {
      requireHomeAttachment(runtime, params.dispatchId, authenticatedCallerFingerprint)
      runtime
        .getOrchestrationDb()
        .setRemoteAttachmentGameEffortPlan(params.dispatchId, params.gameEffortPlan)
      return { dispatchId: params.dispatchId, kept: true }
    }
  })
]

/** Sends a plan the lead wrote to the host its member runs on; null for a member on this host. */
export async function pushFederatedGameEffortPlan(
  runtime: OrcaRuntimeService,
  federated: FederatedDispatchRow | undefined,
  gameEffortPlan: { ticket: string; plan: GameEffortPlan }
): Promise<GameEffortPlanHostNote | null> {
  if (!federated) {
    return null
  }
  const host = federated.environment_name
  try {
    const server = resolvePinnedFederatedServer(runtime, federated)
    const status = (await runtime.callOrchestrationWorkerServer(
      server.environmentId,
      'status.get',
      undefined,
      15_000
    )) as RuntimeStatus
    if (
      !status.capabilities?.includes(
        ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_PUSH_RUNTIME_CAPABILITY
      )
    ) {
      return { host, carried: 'older-host' }
    }
    await runtime.callOrchestrationWorkerServer(
      server.environmentId,
      'orchestration.federationEffortPlan',
      { dispatchId: federated.dispatch_id, gameEffortPlan },
      15_000,
      { orchestrationRequestId: randomUUID() }
    )
    return { host, carried: 'sent' }
  } catch {
    return { host, carried: 'unreachable' }
  }
}
