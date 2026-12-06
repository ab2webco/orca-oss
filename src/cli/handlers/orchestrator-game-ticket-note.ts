import type { CommandHandler } from '../dispatch'
import { resolvePlaneWriteTarget, throwOnPlaneMutationFailure } from '../plane-request-builders'
import type { PlaneMutationResult } from '../../shared/plane-types'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'

const PLANE_WRITE_TIMEOUT_MS = 75_000

type Ctx = Pick<Parameters<CommandHandler>[0], 'client' | 'cwd'>

/** Where a note to a ticket went: posted, or the reason it was not, for the lead to record by hand. */
export type GameTicketNote = { posted: true } | { posted: false; reason: string }

const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim()

/** Posts a comment on the lead's ticket; only Plane is written today, any other tracker says so (ORCA-1600). */
export async function postGameTicketNote(
  { client, cwd }: Ctx,
  state: Pick<OrchestratorGameState, 'project'>,
  ticket: string,
  body: string
): Promise<GameTicketNote> {
  const provider = state.project?.todo?.provider
  if (provider !== 'plane') {
    return {
      posted: false,
      reason: `Orca writes notes only to Plane, and this project's tracker is ${provider ?? 'not set'}`
    }
  }
  try {
    const target = await resolvePlaneWriteTarget({ flags: new Map([['id', ticket]]), client, cwd })
    const response = await client.call<PlaneMutationResult>(
      'plane.addWorkItemComment',
      {
        projectId: target.projectId,
        workItemId: target.workItemId,
        body,
        workspaceId: target.workspaceId
      },
      { timeoutMs: PLANE_WRITE_TIMEOUT_MS }
    )
    throwOnPlaneMutationFailure(response.result)
    return { posted: true }
  } catch (error) {
    return { posted: false, reason: reasonOf(error) }
  }
}
