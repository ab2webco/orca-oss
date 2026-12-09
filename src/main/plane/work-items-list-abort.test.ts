import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlaneClientForWorkspace } from './client'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type * as PlaneWorkspaceStore from './plane-workspace-store'

/**
 * ORCA-1650: the CLI closes its socket when it gives up on `orca plane list`,
 * and the transport aborts the call's signal. The walk across 57 projects must
 * then stop asking Plane, or it spends the workspace's 60-a-minute budget that
 * the next list, `plane project list` and the board queue behind.
 */
const { netFetchMock, getClientsMock } = vi.hoisted(() => ({
  netFetchMock: vi.fn(),
  getClientsMock: vi.fn()
}))

vi.mock('electron', () => ({
  net: { fetch: netFetchMock },
  session: { defaultSession: {} }
}))

vi.mock('../network/proxy-settings', () => ({
  ensureElectronProxyFromEnvironment: async () => undefined
}))

vi.mock('./plane-workspace-store', async (importOriginal) => ({
  ...(await importOriginal<typeof PlaneWorkspaceStore>()),
  getClients: getClientsMock,
  getCachedViewer: () => null
}))

import { RpcDispatcher } from '../runtime/rpc/dispatcher'
import { PLANE_METHODS } from '../runtime/rpc/methods/plane'
import { listWorkItems, searchWorkItems } from './work-items'
import { clearWorkItemReferenceCachesForTest } from './plane-work-item-reference-resolution'
import { clearPlaneListPageSizeFallbackForTest } from './plane-work-item-list-pages'

const CLIENT: PlaneClientForWorkspace = {
  baseUrl: 'https://plane.example.com',
  workspaceSlug: 'acme',
  headers: { 'x-api-key': 'key', 'x-workspace-slug': 'acme' }
}
const PROJECTS = Array.from({ length: 57 }, (_unused, index) => ({
  id: `proj-${index}`,
  identifier: `P${index}`,
  name: `Project ${String(index).padStart(2, '0')}`
}))
const FIRST_BATCH = 4

// Why the headers: a server allowing more than 60 a minute keeps the full walk inside the test.
function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json',
      'X-RateLimit-Remaining': '1000',
      'X-RateLimit-Reset': String(Math.ceil(Date.now() / 1000) + 60)
    }
  })
}

// Answers like Plane and calls `onWorkItemPage` with each project's page read so far.
function fakePlane(onWorkItemPage: (pagesRead: number) => void = () => {}): string[] {
  const requests: string[] = []
  netFetchMock.mockImplementation(async (url: string) => {
    requests.push(url)
    const { pathname } = new URL(url)
    if (pathname.endsWith('/workspaces/acme/projects/')) {
      return json({ results: PROJECTS, next_cursor: '', next_page_results: false })
    }
    if (pathname.endsWith('/members/') || pathname.endsWith('/labels/')) {
      return json([])
    }
    if (pathname.endsWith('/states/')) {
      return json({ results: [], next_cursor: '', next_page_results: false })
    }
    const projectId = /\/projects\/([^/]+)\/work-items\/$/.exec(pathname)?.[1]
    if (!projectId) {
      throw new Error(`unexpected request ${url}`)
    }
    onWorkItemPage(requests.filter((one) => one.includes('/work-items/')).length)
    return json({
      results: [{ id: `${projectId}-1`, project: projectId, sequence_id: 1, name: 'Item' }],
      next_cursor: '',
      next_page_results: false
    })
  })
  return requests
}

function laterProjectPages(requests: string[]): string[] {
  const later = new Set(PROJECTS.slice(FIRST_BATCH).map((project) => project.id))
  return requests.filter((url) => {
    const projectId = /\/projects\/([^/]+)\/work-items\//.exec(url)?.[1]
    return projectId !== undefined && later.has(projectId)
  })
}

const dispatcher = new RpcDispatcher({
  runtime: {
    getRuntimeId: () => 'test-runtime',
    planeListWorkItems: listWorkItems,
    planeSearchWorkItems: searchWorkItems
  } as unknown as OrcaRuntimeService,
  methods: PLANE_METHODS
})

function dispatch(method: string, params: unknown, signal?: AbortSignal) {
  return dispatcher.dispatch({ id: 'req-1', authToken: 'tok', method, params }, { signal })
}

beforeEach(() => {
  netFetchMock.mockReset()
  getClientsMock.mockReset()
  getClientsMock.mockResolvedValue([CLIENT])
  clearWorkItemReferenceCachesForTest()
  clearPlaneListPageSizeFallbackForTest()
})

describe('an abandoned plane list stops reading Plane (ORCA-1650)', () => {
  it.each([
    ['plane.listWorkItems', { filter: 'all' }],
    ['plane.searchWorkItems', { query: 'priority = high' }]
  ])('%s reads no later project once its signal aborts', async (name, params) => {
    const abort = new AbortController()
    const requests = fakePlane((pagesRead) => {
      if (pagesRead === FIRST_BATCH) {
        abort.abort()
      }
    })

    const response = await dispatch(name, params, abort.signal)

    expect(response.ok).toBe(false)
    expect(requests.some((url) => url.includes('/proj-0/work-items/'))).toBe(true)

    expect(laterProjectPages(requests)).toEqual([])
  })

  it('walks every project when the caller passes no signal', async () => {
    const requests = fakePlane()

    const response = await dispatch('plane.listWorkItems', { filter: 'all' })

    expect(response.ok && (response.result as unknown[]).length).toBe(PROJECTS.length)
    expect(laterProjectPages(requests)).toHaveLength(PROJECTS.length - FIRST_BATCH)
  })
})
