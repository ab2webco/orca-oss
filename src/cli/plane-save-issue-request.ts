import type { PlaneState, PlaneViewer, PlaneWorkItemUpdate } from '../shared/plane-types'
import type { RuntimeClient } from './runtime-client'
import { RuntimeClientError } from './runtime-client'
import { getOptionalStringFlag, getRepeatedStringFlag, getRequiredStringFlag } from './flags'
import {
  getPlanePriorityFlag,
  readPlaneBody,
  resolvePlaneParentFlag,
  resolvePlaneStateId,
  resolvePlaneWriteTarget
} from './plane-request-builders'

export type PlaneUpdateWorkItemRequest = {
  projectId: string
  workItemId: string
  workspaceId?: string
  updates: PlaneWorkItemUpdate
}

/** The PATCH, plus what the close gate reads: the ticket id and the state --state names. */
export type PlaneSaveIssuePlan = {
  request: PlaneUpdateWorkItemRequest
  identifier: string
  state?: PlaneState
}

// Assembles a partial PATCH for `plane save-issue`, resolving --state (name/id)
// and --assignee me client-side against existing RPC reads. Only flags actually
// present become update keys so an omitted field is never written server-side.
export async function buildPlaneSaveIssueRequest(
  flags: Map<string, string | boolean>,
  client: RuntimeClient,
  cwd: string
): Promise<PlaneSaveIssuePlan> {
  const { workItemId, projectId, workspaceId, identifier } = await resolvePlaneWriteTarget({
    flags,
    client,
    cwd
  })
  const updates: PlaneWorkItemUpdate = {}

  const title = getOptionalStringFlag(flags, 'title')
  if (title !== undefined) {
    updates.title = title
  }
  let state: PlaneState | undefined
  if (flags.has('state')) {
    state = await resolveState(flags, client, projectId, workspaceId)
    updates.stateId = state.id
  }
  if (flags.has('assignee')) {
    updates.assigneeIds = await resolveAssigneeIds(flags, client, workspaceId)
  }
  if (flags.has('priority')) {
    updates.priority = getPlanePriorityFlag(flags, 'priority')
  }
  if (flags.has('label')) {
    updates.labelIds = getRepeatedStringFlag(flags, 'label')
  }
  const description = await readPlaneBody(flags, cwd, { required: false })
  if (description !== undefined) {
    updates.description = description
  }
  const parentId = await resolvePlaneParentFlag(flags, client, projectId, workspaceId)
  if (parentId !== undefined) {
    updates.parentId = parentId
  }
  const startDate = getOptionalStringFlag(flags, 'start-date')
  if (startDate !== undefined) {
    updates.startDate = startDate
  }
  const targetDate = getOptionalStringFlag(flags, 'target-date')
  if (targetDate !== undefined) {
    updates.targetDate = targetDate
  }

  return {
    request: { projectId, workItemId, workspaceId, updates },
    identifier,
    ...(state ? { state } : {})
  }
}

async function resolveState(
  flags: Map<string, string | boolean>,
  client: RuntimeClient,
  projectId: string,
  workspaceId: string | undefined
): Promise<PlaneState> {
  const input = getRequiredStringFlag(flags, 'state')
  const response = await client.call<PlaneState[]>('plane.listStates', {
    projectId,
    workspaceId
  })
  const id = resolvePlaneStateId(response.result, input)
  return response.result.find((one) => one.id === id) as PlaneState
}

export async function resolveStateId(
  flags: Map<string, string | boolean>,
  client: RuntimeClient,
  projectId: string,
  workspaceId: string | undefined
): Promise<string> {
  return (await resolveState(flags, client, projectId, workspaceId)).id
}

export async function resolveAssigneeIds(
  flags: Map<string, string | boolean>,
  client: RuntimeClient,
  workspaceId: string | undefined
): Promise<string[]> {
  const value = getRequiredStringFlag(flags, 'assignee')
  if (value === 'null') {
    return []
  }
  if (value === 'me') {
    return [await resolveViewerId(client, workspaceId)]
  }
  return [value]
}

export async function resolveViewerId(
  client: RuntimeClient,
  workspaceId: string | undefined
): Promise<string> {
  const response = await client.call<PlaneViewer | null>('plane.getMe', {
    workspaceId
  })
  if (!response.result?.id) {
    throw new RuntimeClientError(
      'plane_viewer_unavailable',
      'Could not resolve the connected Plane user for --me'
    )
  }
  return response.result.id
}
