import type { PlaneWorkItem } from '../../shared/plane-types'
import { planeWorkItemMatchesListFlags } from '../../shared/plane-list-flag-match'
import type { CommandHandler } from '../dispatch'
import { getOptionalPositiveIntegerFlag, getOptionalStringFlag } from '../flags'
import { printResult } from '../format'
import { getPlaneListFilter } from '../plane-request-builders'
import { formatPlaneList } from '../plane-format'
import { planeSlowReadError } from '../plane-slow-read-error'

export const runPlaneList: CommandHandler = async ({ flags, client, json }) => {
  const filter = getPlaneListFilter(flags)
  const limit = getOptionalPositiveIntegerFlag(flags, 'limit')
  const listFlags = {
    state: getOptionalStringFlag(flags, 'state'),
    priority: getOptionalStringFlag(flags, 'priority')
  }
  // Why: the host narrows by these and stops paging at --limit (Plane's REST
  // v1 has no state filter, so it cannot be pushed to Plane itself).
  const response = await client
    .call<PlaneWorkItem[]>('plane.listWorkItems', {
      projectId: getOptionalStringFlag(flags, 'project'),
      filter,
      workspaceId: getOptionalStringFlag(flags, 'workspace'),
      ...listFlags,
      limit
    })
    .catch((error: unknown) => {
      throw planeSlowReadError('plane list', error)
    })
  // Narrowed again here: a host that predates those params returns the full list.
  const filtered = response.result.filter((item) => planeWorkItemMatchesListFlags(item, listFlags))
  const items = limit === undefined ? filtered : filtered.slice(0, limit)
  // A host that stopped at --limit returns exactly --limit, so that count is a floor.
  const matchedIsTotal = limit === undefined || filtered.length !== limit
  printResult({ ...response, result: items }, json, (rows) =>
    formatPlaneList(rows, { filter, matched: filtered.length, matchedIsTotal })
  )
}
