import { z } from 'zod'
import {
  GAME_LAUNCH_KIND_SOURCES,
  GAME_TICKET_KINDS
} from '../../../../shared/orchestrator-game-ticket-kind'
import { gameEffortPlanOf } from '../../../../shared/orchestrator-game-effort-plan'
import { GAME_MCP_SERVER_NAME_MAX } from '../../../../shared/orchestrator-game-member-mcp'
import { GAME_MCP_GRANT_MAX } from '../../../../shared/orchestrator-game-member-mcp-grant'
import { GAME_MEMBER_PERMISSIONS } from '../../../../shared/orchestrator-game-member-permission'
import { OptionalFiniteNumber, OptionalString, requiredString } from '../schemas'

export const OptionalWorkerLaunchPreference = z
  .string()
  .min(1)
  .max(512)
  .refine((value) => value === value.trim(), 'Surrounding whitespace is invalid')
  .optional()

// Why optional: only `game launch` sends it, for a model it picked by ticket kind (ORCA-851).
export const OptionalWorkerModelChosenBy = z
  .object({
    by: z.literal('lead'),
    kind: z.enum(GAME_TICKET_KINDS),
    source: z.enum(GAME_LAUNCH_KIND_SOURCES)
  })
  .optional()

// Why optional: only `game launch` sends it, for a member on a paired host (ORCA-1603).
export const OptionalCarriedGameEffortPlan = z
  .object({
    ticket: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/),
    plan: z.unknown().transform((raw, ctx) => {
      const plan = gameEffortPlanOf(raw)
      if (!plan) {
        ctx.addIssue({ code: 'custom', message: 'The effort plan cannot be read.' })
        return z.NEVER
      }
      return plan
    })
  })
  .optional()

// Why optional: only `game launch --mcp` sends it; `[]` grants no server at all (ORCA-1669).
export const OptionalMcpGrant = z
  .array(z.string().min(1).max(GAME_MCP_SERVER_NAME_MAX))
  .max(GAME_MCP_GRANT_MAX)
  .optional()

// Why optional and never `default`: only `game launch` sends it, for a member it narrows (ORCA-1670).
export const OptionalMemberPermission = z
  .enum(GAME_MEMBER_PERMISSIONS)
  .exclude(['default'])
  .optional()

export const WorkerStartParams = z.object({
  task: requiredString('Missing --task'),
  on: OptionalString,
  run: OptionalString,
  from: requiredString('Missing --from'),
  worktree: OptionalString,
  name: OptionalString,
  repo: OptionalString,
  baseBranch: OptionalString,
  displayName: OptionalString,
  comment: OptionalString,
  setup: z.enum(['run', 'skip', 'inherit']).optional(),
  terminal: OptionalString,
  agent: OptionalString,
  claudeAccountId: OptionalString,
  codexAccountId: OptionalString,
  // Why a selector, not an id: with --on the host resolves `auto` or an email against its own roster (ORCA-798).
  remoteAccount: OptionalString,
  // Why optional: an older CLI never sends the unset policy's auto, so its absence means typed (ORCA-891).
  remoteAccountByDefault: z.boolean().optional(),
  // Why: orchestrator.accounts as a list, which the host's `auto` must pick from (ORCA-891).
  remoteAllowedAccounts: z.array(z.string().min(1).max(320)).min(1).max(100).optional(),
  // Why: emails the host's account pick must never land on, such as a reviewer's author (ORCA-1524).
  remoteExcludedAccounts: z.array(z.string().min(1).max(320)).min(1).max(20).optional(),
  model: OptionalWorkerLaunchPreference,
  effort: OptionalWorkerLaunchPreference,
  modelChosenBy: OptionalWorkerModelChosenBy,
  retryOf: OptionalString,
  timeoutMs: OptionalFiniteNumber,
  devMode: z.boolean().optional(),
  // Why optional: only `orca game launch` sends it; an older runtime ignores it and starts plain.
  game: z.boolean().optional(),
  gameEffortPlan: OptionalCarriedGameEffortPlan,
  mcpGrant: OptionalMcpGrant,
  memberPermission: OptionalMemberPermission,
  // Why optional: an older CLI omits it and starts at once, as before (ORCA-746).
  setupAdmission: z.enum(['queue']).optional()
})

export type WorkerStartInput = z.infer<typeof WorkerStartParams>
