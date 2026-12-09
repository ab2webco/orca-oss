import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlaneClientForWorkspace } from './client'
import type { PlaneViewer } from '../../shared/plane-types'

/**
 * ORCA-1619: `plane list --filter assigned` over a workspace with 57 projects.
 * Every request spends the workspace's Plane rate budget (60 a minute until the
 * server reports more), so the count of requests is what decides whether the
 * list answers inside the CLI's timeout.
 */
const { getClientsMock, planeRequestMock, getCachedViewerMock } = vi.hoisted(() => ({
  getClientsMock: vi.fn(),
  planeRequestMock: vi.fn(),
  getCachedViewerMock: vi.fn((): PlaneViewer | null => null)
}))

vi.mock('./client', () => ({
  acquire: vi.fn(async () => undefined),
  release: vi.fn(),
  getClients: getClientsMock,
  planeRequest: planeRequestMock,
  PlaneApiError: class extends Error {},
  clearWorkspaceTokenOnAuthError: vi.fn(),
  USERS_ME_PATH: '/api/v1/users/me/',
  toViewer: () => ({ id: '', displayName: 'Plane user', email: null })
}))

vi.mock('./plane-workspace-store', () => ({
  getCachedViewer: getCachedViewerMock,
  setCachedViewer: vi.fn(),
  getPlaneWorkspaceId: (baseUrl: string, workspaceSlug: string) => `${baseUrl}\n${workspaceSlug}`
}))

import { listWorkItems } from './work-items'
import { clearWorkItemReferenceCachesForTest } from './plane-work-item-reference-resolution'
import { clearPlaneListPageSizeFallbackForTest } from './plane-work-item-list-pages'

const CLIENT: PlaneClientForWorkspace = {
  baseUrl: 'https://plane.example.com',
  workspaceSlug: 'acme',
  headers: { 'x-api-key': 'key', 'x-workspace-slug': 'acme' }
}
const PROJECT_COUNT = 57
const PROJECTS = Array.from({ length: PROJECT_COUNT }, (_unused, index) => ({
  id: `proj-${index}`,
  identifier: `P${index}`,
  name: `Project ${String(index).padStart(2, '0')}`
}))
// The viewer has work in two projects only, as on a board shared by a team.
const VIEWER_PROJECTS = new Set(['proj-3', 'proj-40'])
const STATES = [
  { id: 'st-todo', name: 'Todo', group: 'unstarted', sequence: 1 },
  { id: 'st-done', name: 'Done', group: 'completed', sequence: 2 }
]

function rawItems(
  projectId: string,
  viewerProjects: ReadonlySet<string> = VIEWER_PROJECTS
): Record<string, unknown>[] {
  return Array.from({ length: 300 }, (_unused, index) => ({
    id: `${projectId}-${index}`,
    project: projectId,
    sequence_id: 300 - index,
    name: `Item ${index}`,
    priority: 'medium',
    state: index % 2 === 0 ? 'st-todo' : 'st-done',
    labels: [],
    assignees:
      viewerProjects.has(projectId) && index % 50 === 0 ? ['me', 'teammate'] : ['teammate'],
    created_by: 'teammate',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z'
  }))
}

// `pageSize` makes the server walk its items by cursor, as a large project does.
function fakePlane(
  options: { viewerProjects?: ReadonlySet<string>; pageSize?: number } = {}
): string[] {
  const requests: string[] = []
  getClientsMock.mockReturnValue([CLIENT])
  planeRequestMock.mockImplementation(async (_client: PlaneClientForWorkspace, url: string) => {
    requests.push(url)
    const { pathname, searchParams } = new URL(url, 'http://placeholder')
    if (pathname.endsWith('/workspaces/acme/projects/')) {
      return { results: PROJECTS, next_cursor: '', next_page_results: false }
    }
    if (pathname.endsWith('/members/')) {
      return [
        { member: { id: 'me', display_name: 'Me' } },
        { member: { id: 'teammate', display_name: 'Teammate' } }
      ]
    }
    if (pathname.endsWith('/states/')) {
      return { results: STATES, next_cursor: '', next_page_results: false }
    }
    const projectId = /\/projects\/([^/]+)\/work-items\/$/.exec(pathname)?.[1]
    if (!projectId) {
      throw new Error(`unexpected request ${url}`)
    }
    const items = rawItems(projectId, options.viewerProjects)
    const size = options.pageSize ?? items.length
    const from = Number(searchParams.get('cursor') ?? 0)
    return {
      results: items.slice(from, from + size),
      next_cursor: String(from + size),
      next_page_results: from + size < items.length
    }
  })
  return requests
}

function workItemPagesOf(requests: string[], projectId: string): string[] {
  return requests.filter((url) => url.includes(`/projects/${projectId}/work-items/`))
}

function referenceReadsOutside(requests: string[], projects: ReadonlySet<string>): string[] {
  return requests.filter((url) => {
    const projectId = /\/projects\/([^/]+)\/(states|labels|members)\//.exec(url)?.[1]
    return projectId !== undefined && !projects.has(projectId)
  })
}

beforeEach(() => {
  planeRequestMock.mockReset()
  getClientsMock.mockReset()
  getCachedViewerMock.mockReset()
  getCachedViewerMock.mockReturnValue({ id: 'me', displayName: 'Me', email: null })
  clearWorkItemReferenceCachesForTest()
  clearPlaneListPageSizeFallbackForTest()
})

describe('plane list --filter assigned across 57 projects (ORCA-1619)', () => {
  it('reads states and members only for the projects that hold the viewer’s items', async () => {
    const requests = fakePlane()

    const listed = await listWorkItems({ filter: 'assigned', limit: 5 })

    expect(listed).toHaveLength(5)
    expect(listed.every((item) => item.assignees?.some((user) => user.id === 'me'))).toBe(true)
    expect(listed[0].assignees).toContainEqual({ id: 'me', displayName: 'Me' })
    expect(referenceReadsOutside(requests, VIEWER_PROJECTS)).toEqual([])
    // One project list, one page per project, and the references of two projects.
    expect(requests.length).toBeLessThanOrEqual(1 + PROJECT_COUNT + 2 * 2)
  })

  it('returns the same items as before with no --limit', async () => {
    const requests = fakePlane()

    const listed = await listWorkItems({ filter: 'assigned' })

    expect(listed.map((item) => item.id)).toEqual(
      PROJECTS.filter((project) => VIEWER_PROJECTS.has(project.id)).flatMap((project) =>
        rawItems(project.id)
          .filter((raw) => (raw.assignees as string[]).includes('me'))
          .map((raw) => raw.id)
      )
    )
    expect(listed.every((item) => item.state.name !== '')).toBe(true)
    expect(referenceReadsOutside(requests, VIEWER_PROJECTS)).toEqual([])
  })

  it('reads no states for a project page with none of the viewer’s items', async () => {
    const requests = fakePlane({ pageSize: 100 })

    const listed = await listWorkItems({ filter: 'assigned', limit: 5 })

    expect(listed.map((item) => item.id)).toEqual([
      'proj-3-0',
      'proj-3-50',
      'proj-3-100',
      'proj-3-150',
      'proj-3-200'
    ])
    expect(workItemPagesOf(requests, 'proj-0')).toHaveLength(3)
    expect(referenceReadsOutside(requests, VIEWER_PROJECTS)).toEqual([])
  })

  it('reads no further project once those read hold --limit matches', async () => {
    const everyProject = new Set(PROJECTS.map((project) => project.id))
    const requests = fakePlane({ viewerProjects: everyProject })

    const listed = await listWorkItems({ filter: 'assigned', limit: 5 })

    expect(listed.map((item) => item.id)).toEqual([
      'proj-0-0',
      'proj-0-50',
      'proj-0-100',
      'proj-0-150',
      'proj-0-200'
    ])
    // The first batch of four projects runs together; nothing after it is read.
    expect(workItemPagesOf(requests, 'proj-3')).toHaveLength(1)
    expect(workItemPagesOf(requests, 'proj-4')).toEqual([])
    expect(requests.length).toBeLessThanOrEqual(1 + 4 + 4 * 2)
  })

  it('keeps reading states everywhere for a filter that needs them', async () => {
    const requests = fakePlane()

    await listWorkItems({ filter: 'all', limit: 5 })

    expect(requests.some((url) => url.includes('/proj-0/states/'))).toBe(true)
  })
})
