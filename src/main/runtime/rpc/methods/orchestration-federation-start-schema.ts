import { z } from 'zod'
import { ORCHESTRATOR_GAME_SCENE_MAX_BYTES } from '../../../../shared/orchestrator-game-scene'
import { OptionalFiniteNumber, OptionalString, requiredString } from '../schemas'
import {
  OptionalCarriedGameEffortPlan,
  OptionalMcpGrant,
  OptionalMemberPermission,
  OptionalWorkerLaunchPreference,
  OptionalWorkerModelChosenBy
} from './orchestration-worker-start-schema'

const QuotaWindowParams = z
  .object({ usedPercent: z.number().finite(), resetsAt: z.number().finite().nullable() })
  .nullable()

export const GameAccountReadingParams = z.object({
  provider: z.enum(['claude', 'codex']),
  email: z.string().min(1).max(320),
  session: QuotaWindowParams,
  weekly: QuotaWindowParams
})

export const FederationAttachStartParams = z.object({
  dispatchId: requiredString('Missing Dispatch ID'),
  taskId: requiredString('Missing Task ID'),
  taskSpec: requiredString('Missing Task spec'),
  protocolVersion: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6)
  ]),
  worktree: requiredString('Missing remote worktree selector'),
  name: OptionalString,
  repo: OptionalString,
  baseBranch: OptionalString,
  displayName: OptionalString,
  comment: OptionalString,
  setup: z.enum(['run', 'skip', 'inherit']).optional(),
  setupSource: z.enum(['explicit_request', 'orchestration_default']).optional(),
  terminal: OptionalString,
  agent: OptionalString,
  model: OptionalWorkerLaunchPreference,
  effort: OptionalWorkerLaunchPreference,
  // Why optional: the home sends it only to a host advertising the launch-chosen-by capability.
  modelChosenBy: OptionalWorkerModelChosenBy,
  timeoutMs: OptionalFiniteNumber,
  devMode: z.boolean().optional(),
  // Why optional: the home sends both only to a host advertising the game-member capability.
  game: z.boolean().optional(),
  setupAdmission: z.enum(['queue']).optional(),
  // Why optional: the home sends it only to a host advertising the game-scene capability.
  gameScene: z
    .object({
      id: z.string().min(1).max(512),
      text: z.string().max(ORCHESTRATOR_GAME_SCENE_MAX_BYTES)
    })
    .optional(),
  // Why optional: the home sends it only to a host advertising the game-effort-plan capability.
  gameEffortPlan: OptionalCarriedGameEffortPlan,
  // Why optional: the home sends it only to a host advertising the member-mcp-grant capability.
  mcpGrant: OptionalMcpGrant,
  // Why optional: the home sends it only to a host advertising the member-permission capability.
  memberPermission: OptionalMemberPermission,
  // Why optional: the home sends it only to a host advertising the member-account capability.
  account: z.string().min(1).max(320).optional(),
  // Why optional: sent with `auto` only to a host advertising the member-account-allowed capability.
  allowedAccounts: z.array(z.string().min(1).max(320)).min(1).max(100).optional(),
  // Why optional: sent only to a host advertising the member-account-excluded capability (ORCA-1524).
  excludedAccounts: z.array(z.string().min(1).max(320)).min(1).max(20).optional(),
  // Why optional: sent with `auto` only to a host advertising the member-account-readings capability.
  accountReadings: z.array(GameAccountReadingParams).max(100).optional()
})

export type FederationAttachStartInput = z.infer<typeof FederationAttachStartParams>
