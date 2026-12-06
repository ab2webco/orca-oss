import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlaneClientForWorkspace } from './client'
import type { PlaneViewer } from '../../shared/plane-types'
import { FetchResponseBodyTooLargeError } from '../../shared/fetch-response-body'

/**
 * ORCA-1591: a fake Plane CE that pages the way apps/api/plane/utils/paginator.py
 * does at v1.3.1 (offset cursor `<per_page>:<page>:0`, max 1000 a page), and
 * records every request, so the tests count what a list costs.
 */
const {
  acquireMock,
  releaseMock,
  getClientsMock,
  planeRequestMock,
  getCachedViewerMock,
  setCachedViewerMock,
  MockPlaneApiError
} = vi.hoisted(() => ({
  acquireMock: vi.fn(async () => undefined),
  releaseMock: vi.fn(),
  getClientsMock: vi.fn(),
  planeRequestMock: vi.fn(),
  getCachedViewerMock: vi.fn((): PlaneViewer | null => null),
  setCachedViewerMock: vi.fn(),
  MockPlaneApiError: class extends Error {
    constructor(
      message: string,
      readonly status: number | null = null
    ) {
      super(message)
    }
  }
}))

vi.mock('./client', () => ({
  acquire: acquireMock,
  release: releaseMock,
  getClients: getClientsMock,
  planeRequest: planeRequestMock,
  PlaneApiError: MockPlaneApiError,
  clearWorkspaceTokenOnAuthError: vi.fn(),
  USERS_ME_PATH: '/api/v1/users/me/',
  toViewer: () => ({ id: '', displayName: 'Plane user', email: null })
}))

vi.mock('./plane-workspace-store', () => ({
  getCachedViewer: getCachedViewerMock,
  setCachedViewer: setCachedViewerMock,
  getPlaneWorkspaceId: (baseUrl: string, workspaceSlug: string) => `${baseUrl}\n${workspaceSlug}`
}))

import { listWorkItems, searchWorkItems } from './work-items'
import { clearWorkItemReferenceCachesForTest } from './plane-work-item-reference-resolution'
import { clearPlaneListPageSizeFallbackForTest } from './plane-work-item-list-pages'

const CLIENT: PlaneClientForWorkspace = {
  baseUrl: 'https://plane.example.com',
  workspaceSlug: 'acme',
  headers: { 'x-api-key': 'key', 'x-workspace-slug': 'acme' }
}
const ALPHA = { id: 'proj-1', identifier: 'ALPHA', name: 'Alpha' }
const BETA = { id: 'proj-2', identifier: 'BETA', name: 'Beta' }
const STATES = [
  { id: 'st-todo', name: 'Todo', group: 'unstarted', sequence: 1 },
  { id: 'st-doing', name: 'In Progress', group: 'started', sequence: 2 },
  { id: 'st-done', name: 'Done', group: 'completed', sequence: 3 }
]
// The board ORCA-1591 measured: 1574 items took 16 requests at 100 a page.
const BOARD_SIZE = 1574

type RawItem = Record<string, unknown>

function rawItem(projectId: string, seq: number, state: string, assignees: string[] = []): RawItem {
  return {
    id: `${projectId}-${seq}`,
    project: projectId,
    sequence_id: seq,
    name: `Item ${seq}`,
    priority: seq % 2 === 0 ? 'high' : 'low',
    // List rows carry bare UUIDs: the list path sends no expand (ORCA-333).
    state,
    labels: [],
    assignees,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z'
  }
}

// Newest first, as Plane orders by -created_at; one Todo in every 20.
function board(projectId: string, size: number, stateAt: (index: number) => string): RawItem[] {
  return Array.from({ length: size }, (_unused, index) =>
    rawItem(projectId, size - index, stateAt(index))
  )
}

const mixedState = (index: number) =>
  index % 20 === 3 ? 'st-todo' : index % 3 === 0 ? 'st-done' : 'st-doing'

type FakePlane = {
  requests: string[]
  workItemPages: () => string[]
}

function fakePlane(
  boards: Record<string, RawItem[]>,
  server: {
    clampTo?: number
    refuseAbove?: number
    oversizeAbove?: number
  } = {}
): FakePlane {
  const requests: string[] = []
  getClientsMock.mockReturnValue([CLIENT])
  planeRequestMock.mockImplementation(async (_client: PlaneClientForWorkspace, url: string) => {
    requests.push(url)
    const { pathname, searchParams } = new URL(url, 'http://placeholder')
    if (pathname.endsWith('/projects/')) {
      const projects = [ALPHA, BETA].filter((project) => boards[project.id])
      return { results: projects, next_cursor: '', next_page_results: false }
    }
    if (pathname.endsWith('/members/')) {
      return [{ member: { id: 'me', display_name: 'Me' } }]
    }
    if (pathname.endsWith('/states/')) {
      return { results: STATES, next_cursor: '', next_page_results: false }
    }
    const projectId = /\/projects\/([^/]+)\/work-items\/$/.exec(pathname)?.[1]
    if (!projectId) {
      throw new Error(`unexpected request ${url}`)
    }
    const asked = Number(searchParams.get('per_page'))
    if (server.refuseAbove !== undefined && asked > server.refuseAbove) {
      throw new MockPlaneApiError(
        `Invalid per_page value. Cannot exceed ${server.refuseAbove}.`,
        400
      )
    }
    if (server.oversizeAbove !== undefined && asked > server.oversizeAbove) {
      throw new FetchResponseBodyTooLargeError(17 * 1024 * 1024, 16 * 1024 * 1024)
    }
    const perPage = Math.min(asked, server.clampTo ?? 1000)
    const pageIndex = Number(searchParams.get('cursor')?.split(':')[1] ?? 0)
    const items = boards[projectId] ?? []
    const start = pageIndex * perPage
    return {
      results: items.slice(start, start + perPage),
      next_cursor: `${perPage}:${pageIndex + 1}:0`,
      next_page_results: start + perPage < items.length
    }
  })
  return {
    requests,
    workItemPages: () => requests.filter((url) => url.includes('/work-items/'))
  }
}

function ids(items: { id: string }[]): string[] {
  return items.map((item) => item.id)
}

beforeEach(() => {
  planeRequestMock.mockReset()
  getClientsMock.mockReset()
  getCachedViewerMock.mockReset()
  getCachedViewerMock.mockReturnValue(null)
  clearWorkItemReferenceCachesForTest()
  clearPlaneListPageSizeFallbackForTest()
})

describe('Plane list paging (ORCA-1591)', () => {
  it('reads a 1574-item board in 2 requests at 1000 a page, every item in order', async () => {
    const items = board(ALPHA.id, BOARD_SIZE, mixedState)
    const plane = fakePlane({ [ALPHA.id]: items })

    const listed = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'everything'
    })

    expect(plane.workItemPages()).toHaveLength(2)
    expect(plane.workItemPages()[0]).toContain('per_page=1000')
    expect(ids(listed)).toEqual(items.map((item) => item.id))
  })

  it('stops after the first page once --limit Todo items are found, with the same first 10', async () => {
    const plane = fakePlane({
      [ALPHA.id]: board(ALPHA.id, BOARD_SIZE, mixedState)
    })
    const full = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'all',
      state: 'todo'
    })
    const fullPages = plane.workItemPages().length
    plane.requests.length = 0

    const limited = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'all',
      state: 'todo',
      limit: 10
    })

    expect(fullPages).toBe(2)
    expect(plane.workItemPages()).toHaveLength(1)
    expect(full.length).toBeGreaterThan(10)
    expect(ids(limited)).toEqual(ids(full).slice(0, 10))
    expect(limited.every((item) => item.state.name === 'Todo')).toBe(true)
  })

  it('keeps paging while the matches lie past the first page', async () => {
    const lateTodo = (index: number) => (index >= 1200 && index % 7 === 0 ? 'st-todo' : 'st-doing')
    const plane = fakePlane({
      [ALPHA.id]: board(ALPHA.id, BOARD_SIZE, lateTodo)
    })
    const full = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'all',
      state: 'Todo'
    })
    plane.requests.length = 0

    const limited = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'all',
      state: 'Todo',
      limit: 10
    })

    expect(plane.workItemPages()).toHaveLength(2)
    expect(ids(limited)).toEqual(ids(full).slice(0, 10))
  })

  it('keeps the full-walk order across projects when each one stops at --limit', async () => {
    const fewTodo = (index: number) => (index < 4 ? 'st-todo' : 'st-doing')
    fakePlane({
      [ALPHA.id]: board(ALPHA.id, 1200, fewTodo),
      [BETA.id]: board(BETA.id, BOARD_SIZE, mixedState)
    })
    const full = await listWorkItems({
      filter: 'all',
      state: 'todo'
    })

    const limited = await listWorkItems({
      filter: 'all',
      state: 'todo',
      limit: 10
    })

    expect(ids(limited)).toEqual(ids(full).slice(0, 10))
    expect(ids(limited).filter((id) => id.startsWith(ALPHA.id))).toHaveLength(4)
  })

  it('stops early on --filter assigned from the raw assignee ids, without the member list', async () => {
    getCachedViewerMock.mockReturnValue({
      id: 'me',
      displayName: 'Me',
      email: null
    })
    const items: RawItem[] = board(ALPHA.id, BOARD_SIZE, mixedState).map((item, index) => ({
      ...item,
      assignees: index % 10 === 0 ? ['me'] : []
    }))
    const plane = fakePlane({ [ALPHA.id]: items })

    const limited = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'assigned',
      limit: 5
    })

    expect(plane.workItemPages()).toHaveLength(1)
    expect(ids(limited)).toEqual(
      items
        .filter((_item, index) => index % 10 === 0)
        .slice(0, 5)
        .map((item) => item.id)
    )
    expect(limited[0].assignees).toEqual([{ id: 'me', displayName: 'Me' }])
  })

  it('pages correctly when the server silently clamps per_page to 100', async () => {
    const items = board(ALPHA.id, BOARD_SIZE, mixedState)
    const plane = fakePlane({ [ALPHA.id]: items }, { clampTo: 100 })

    const listed = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'everything'
    })

    expect(plane.workItemPages()).toHaveLength(16)
    expect(ids(listed)).toEqual(items.map((item) => item.id))
  })

  it('walks again at 100 when the server refuses 1000, and remembers it', async () => {
    const items = board(ALPHA.id, BOARD_SIZE, mixedState)
    const plane = fakePlane({ [ALPHA.id]: items }, { refuseAbove: 100 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const first = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'everything'
    })
    const firstPages = plane.workItemPages().length
    plane.requests.length = 0
    const second = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'everything'
    })

    expect(ids(first)).toEqual(items.map((item) => item.id))
    expect(firstPages).toBe(17)
    expect(plane.workItemPages()).toHaveLength(16)
    expect(plane.workItemPages()[0]).toContain('per_page=100')
    expect(ids(second)).toEqual(ids(first))
  })

  it('walks again at 100 when a 1000-item page passes the response size guard', async () => {
    const items = board(ALPHA.id, BOARD_SIZE, mixedState)
    fakePlane({ [ALPHA.id]: items }, { oversizeAbove: 100 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const listed = await listWorkItems({
      projectId: ALPHA.id,
      filter: 'everything'
    })

    expect(ids(listed)).toEqual(items.map((item) => item.id))
  })

  it('surfaces a failure that is not about the page size', async () => {
    fakePlane({ [ALPHA.id]: board(ALPHA.id, 10, mixedState) })
    planeRequestMock.mockRejectedValue(new MockPlaneApiError('forbidden', 403))

    await expect(listWorkItems({ projectId: ALPHA.id, filter: 'everything' })).rejects.toThrow(
      'forbidden'
    )
  })

  it('reads the board at 1000 a page for search too', async () => {
    const plane = fakePlane({
      [ALPHA.id]: board(ALPHA.id, BOARD_SIZE, mixedState)
    })

    await searchWorkItems({ query: 'state = "Todo"', projectId: ALPHA.id })

    expect(plane.workItemPages()).toHaveLength(2)
  })
})
