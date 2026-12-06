// Page walk for a project's work-item list, at the largest page Plane serves.
import { PlaneApiError, planeRequest, type PlaneClientForWorkspace } from './client'
import { fetchAllPlanePages, type PlanePage } from './plane-cursor-pagination'
import { FetchResponseBodyTooLargeError } from '../lib/fetch-response-body'
import { JsonTextStructureCapacityError } from '../../shared/json-text-structure-limit'
import {
  INTEGRATION_PAGINATION_MAX_PAGES,
  IntegrationPaginationBudget
} from '../integration-pagination-budget'

type PlaneRecord = Record<string, unknown>

// Plane CE (v0.23 through v1.3.1) serves up to 1000 rows a page:
// apps/api/plane/utils/paginator.py:642 get_per_page(default_per_page=1000,
// max_per_page=1000) and :86 MAX_LIMIT = 1000. At 100 a 1574-item board took 16 requests.
export const PLANE_LIST_PAGE_SIZE = 1000
// Plane's published API reference caps per_page at 100, and CE answers 400 above
// its own cap, so a server that refuses 1000 is walked again at 100.
export const PLANE_LIST_FALLBACK_PAGE_SIZE = 100

// Workspaces that refused the large page; in-process so a server upgrade is retried on restart.
const fallbackWorkspaces = new Set<string>()

export function clearPlaneListPageSizeFallbackForTest(): void {
  fallbackWorkspaces.clear()
}

// Exported: work-items.ts builds the work-item routes from the same base.
export function workItemsBase(
  client: PlaneClientForWorkspace,
  projectId: string | undefined
): string {
  const workspace = `/api/v1/workspaces/${encodeURIComponent(client.workspaceSlug)}`
  return projectId
    ? `${workspace}/projects/${encodeURIComponent(projectId)}/work-items/`
    : `${workspace}/work-items/`
}

function listQuery(pql: string | undefined, cursor: string | undefined, perPage: number): string {
  const params = new URLSearchParams({ per_page: String(perPage) })
  if (pql) {
    params.set('pql', pql)
  }
  if (cursor) {
    params.set('cursor', cursor)
  }
  return params.toString()
}

// A 400 on a plain list read, or a page past the client's response guard, is
// the page size; any other failure is surfaced as it is.
function isPageSizeRefusal(error: unknown): boolean {
  return (
    (error instanceof PlaneApiError && error.status === 400) ||
    error instanceof FetchResponseBodyTooLargeError ||
    error instanceof JsonTextStructureCapacityError
  )
}

function walkPages(
  client: PlaneClientForWorkspace,
  projectId: string,
  pql: string | undefined,
  perPage: number,
  isEnough: ((raws: readonly PlaneRecord[]) => Promise<boolean>) | undefined
): Promise<PlaneRecord[]> {
  return fetchAllPlanePages<PlaneRecord>(
    (cursor) =>
      planeRequest<PlanePage<PlaneRecord>>(
        client,
        `${workItemsBase(client, projectId)}?${listQuery(pql, cursor, perPage)}`
      ),
    new IntegrationPaginationBudget(),
    INTEGRATION_PAGINATION_MAX_PAGES,
    isEnough
  )
}

// Cursor paging is kept as is, so a server that silently clamps per_page still
// walks every page; `isEnough` ends the walk once the caller has what it needs.
export async function fetchProjectWorkItemRaws(
  client: PlaneClientForWorkspace,
  projectId: string,
  pql: string | undefined,
  isEnough?: (raws: readonly PlaneRecord[]) => Promise<boolean>
): Promise<PlaneRecord[]> {
  const workspaceKey = `${client.baseUrl}\n${client.workspaceSlug}`
  if (!fallbackWorkspaces.has(workspaceKey)) {
    try {
      return await walkPages(client, projectId, pql, PLANE_LIST_PAGE_SIZE, isEnough)
    } catch (error) {
      if (!isPageSizeRefusal(error)) {
        throw error
      }
      fallbackWorkspaces.add(workspaceKey)
      console.warn(
        `[plane] ${client.baseUrl} refused ${PLANE_LIST_PAGE_SIZE}-item pages; listing ${PLANE_LIST_FALLBACK_PAGE_SIZE} per page.`
      )
    }
  }
  return walkPages(client, projectId, pql, PLANE_LIST_FALLBACK_PAGE_SIZE, isEnough)
}
