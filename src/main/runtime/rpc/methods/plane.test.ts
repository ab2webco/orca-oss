import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { PLANE_METHODS } from './plane'

function makeRequest(method: string, params?: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method, params }
}

describe('plane RPC methods', () => {
  it('routes Plane connection methods to the runtime server, trimming input', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeStatus: vi.fn().mockResolvedValue({ connected: true, viewer: null }),
      planeTestConnection: vi.fn().mockResolvedValue({ ok: true, viewer: { displayName: 'Ada' } }),
      planeConnect: vi.fn().mockResolvedValue({ ok: true, viewer: { displayName: 'Ada' } }),
      planeSelectWorkspace: vi.fn().mockResolvedValue({ connected: true, viewer: null }),
      planeDisconnect: vi.fn().mockResolvedValue({ ok: true })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    await dispatcher.dispatch(makeRequest('plane.status'))
    await dispatcher.dispatch(makeRequest('plane.testConnection'))
    await dispatcher.dispatch(
      makeRequest('plane.connect', {
        baseUrl: '  https://api.plane.so  ',
        workspaceSlug: '  acme  ',
        apiKey: '  secret-token  '
      })
    )
    await dispatcher.dispatch(makeRequest('plane.selectWorkspace', { workspaceId: '  ws-1  ' }))
    await dispatcher.dispatch(makeRequest('plane.disconnect'))

    expect(runtime.planeStatus).toHaveBeenCalled()
    expect(runtime.planeTestConnection).toHaveBeenCalled()
    expect(runtime.planeConnect).toHaveBeenCalledWith({
      baseUrl: 'https://api.plane.so',
      workspaceSlug: 'acme',
      apiKey: 'secret-token'
    })
    expect(runtime.planeSelectWorkspace).toHaveBeenCalledWith('ws-1')
    expect(runtime.planeDisconnect).toHaveBeenCalledWith(undefined)
  })

  it('carries omitDescription to the runtime, and says nothing when the client did not ask', async () => {
    // The ORCA-437 shape: a key the schema does not declare is stripped in
    // silence, so the phone would ask for a lean list and pay full price with
    // every test still green. This asserts the route, not the response.
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeListWorkItems: vi.fn().mockResolvedValue([])
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    await dispatcher.dispatch(
      makeRequest('plane.listWorkItems', { projectId: 'proj-1', omitDescription: true })
    )
    await dispatcher.dispatch(makeRequest('plane.listWorkItems', { projectId: 'proj-1' }))

    expect(runtime.planeListWorkItems).toHaveBeenNthCalledWith(1, {
      projectId: 'proj-1',
      filter: 'all',
      workspaceId: undefined,
      omitDescription: true
    })
    // Undefined, never `false`: absent has to reach listWorkItems as "not asked".
    expect(runtime.planeListWorkItems).toHaveBeenNthCalledWith(2, {
      projectId: 'proj-1',
      filter: 'all',
      workspaceId: undefined,
      omitDescription: undefined
    })
  })

  it('carries plane list --state, --priority and --limit to the runtime (ORCA-1591)', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeListWorkItems: vi.fn().mockResolvedValue([])
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    await dispatcher.dispatch(
      makeRequest('plane.listWorkItems', {
        projectId: 'proj-1',
        state: 'Todo',
        priority: 'high',
        limit: 10
      })
    )

    expect(runtime.planeListWorkItems).toHaveBeenCalledWith({
      projectId: 'proj-1',
      filter: 'all',
      workspaceId: undefined,
      omitDescription: undefined,
      state: 'Todo',
      priority: 'high',
      limit: 10
    })
  })

  it('lets a work item update clear a date with null while an empty string stays unset', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeUpdateWorkItem: vi.fn().mockResolvedValue({ ok: true })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    const response = await dispatcher.dispatch(
      makeRequest('plane.updateWorkItem', {
        projectId: 'proj-1',
        workItemId: 'wi-3',
        updates: { targetDate: null, startDate: '' }
      })
    )

    expect(response.ok).toBe(true)
    expect(runtime.planeUpdateWorkItem).toHaveBeenCalledWith({
      projectId: 'proj-1',
      workItemId: 'wi-3',
      workspaceId: undefined,
      updates: { targetDate: null, startDate: undefined }
    })
  })

  it('rejects Plane connect when required fields are missing', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeConnect: vi.fn()
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    const response = await dispatcher.dispatch(
      makeRequest('plane.connect', { baseUrl: '', workspaceSlug: 'acme', apiKey: 'secret' })
    )

    expect(response.ok).toBe(false)
    expect(runtime.planeConnect).not.toHaveBeenCalled()
  })

  it('routes Plane work-item queries and mutations to the runtime server', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeListWorkItems: vi.fn().mockResolvedValue([{ id: 'wi-1' }]),
      planeSearchWorkItems: vi.fn().mockResolvedValue([{ id: 'wi-2' }]),
      planeGetWorkItem: vi.fn().mockResolvedValue({ id: 'wi-3' }),
      planeCreateWorkItem: vi.fn().mockResolvedValue({
        ok: true,
        id: 'wi-9',
        identifier: 'PROJ-9',
        url: 'https://x/PROJ-9/'
      }),
      planeUpdateWorkItem: vi.fn().mockResolvedValue({ ok: true }),
      planeAddWorkItemComment: vi.fn().mockResolvedValue({ ok: true, id: 'comment-1' }),
      planeListWorkItemComments: vi.fn().mockResolvedValue([{ id: 'comment-2' }]),
      planeDeleteWorkItemComment: vi.fn().mockResolvedValue({ ok: true })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    await dispatcher.dispatch(
      makeRequest('plane.listWorkItems', { filter: 'assigned', workspaceId: 'ws-1' })
    )
    await dispatcher.dispatch(makeRequest('plane.listWorkItems'))
    await dispatcher.dispatch(
      makeRequest('plane.searchWorkItems', {
        query: '  priority = urgent  ',
        projectId: 'proj-1',
        workspaceId: 'ws-1'
      })
    )
    await dispatcher.dispatch(
      makeRequest('plane.getWorkItem', { workItemId: '  wi-3  ', workspaceId: 'ws-1' })
    )
    await dispatcher.dispatch(
      makeRequest('plane.createWorkItem', {
        projectId: '  proj-1  ',
        title: '  New item  ',
        workspaceId: 'ws-1',
        description: 'body',
        stateId: 'state-1',
        assigneeIds: ['user-1'],
        labelIds: ['bug'],
        priority: 'high'
      })
    )
    await dispatcher.dispatch(
      makeRequest('plane.updateWorkItem', {
        projectId: 'proj-1',
        workItemId: 'wi-3',
        workspaceId: 'ws-1',
        updates: { title: 'Fixed title', stateId: 'state-1', labelIds: ['bug'] }
      })
    )
    await dispatcher.dispatch(
      makeRequest('plane.addWorkItemComment', {
        projectId: 'proj-1',
        workItemId: 'wi-3',
        body: '  Looks good  ',
        workspaceId: 'ws-1'
      })
    )
    await dispatcher.dispatch(
      makeRequest('plane.listWorkItemComments', {
        projectId: 'proj-1',
        workItemId: 'wi-3',
        workspaceId: 'ws-1'
      })
    )
    await dispatcher.dispatch(
      makeRequest('plane.deleteWorkItemComment', {
        projectId: '  proj-1  ',
        workItemId: '  wi-3  ',
        commentId: '  comment-2  ',
        workspaceId: 'ws-1'
      })
    )

    expect(runtime.planeListWorkItems).toHaveBeenCalledWith({
      projectId: undefined,
      filter: 'assigned',
      workspaceId: 'ws-1'
    })
    expect(runtime.planeListWorkItems).toHaveBeenCalledWith({
      projectId: undefined,
      filter: 'all',
      workspaceId: undefined
    })
    expect(runtime.planeSearchWorkItems).toHaveBeenCalledWith({
      query: 'priority = urgent',
      projectId: 'proj-1',
      workspaceId: 'ws-1'
    })
    expect(runtime.planeGetWorkItem).toHaveBeenCalledWith({
      workItemId: 'wi-3',
      projectId: undefined,
      workspaceId: 'ws-1'
    })
    expect(runtime.planeCreateWorkItem).toHaveBeenCalledWith({
      projectId: 'proj-1',
      title: 'New item',
      workspaceId: 'ws-1',
      description: 'body',
      stateId: 'state-1',
      assigneeIds: ['user-1'],
      labelIds: ['bug'],
      priority: 'high',
      startDate: undefined,
      targetDate: undefined,
      parentId: undefined
    })
    expect(runtime.planeUpdateWorkItem).toHaveBeenCalledWith({
      projectId: 'proj-1',
      workItemId: 'wi-3',
      workspaceId: 'ws-1',
      updates: { title: 'Fixed title', stateId: 'state-1', labelIds: ['bug'] }
    })
    expect(runtime.planeAddWorkItemComment).toHaveBeenCalledWith({
      projectId: 'proj-1',
      workItemId: 'wi-3',
      body: 'Looks good',
      workspaceId: 'ws-1'
    })
    expect(runtime.planeListWorkItemComments).toHaveBeenCalledWith({
      projectId: 'proj-1',
      workItemId: 'wi-3',
      workspaceId: 'ws-1'
    })
    expect(runtime.planeDeleteWorkItemComment).toHaveBeenCalledWith({
      projectId: 'proj-1',
      workItemId: 'wi-3',
      commentId: 'comment-2',
      workspaceId: 'ws-1'
    })
  })

  it('rejects an empty Plane search query', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeSearchWorkItems: vi.fn()
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    const response = await dispatcher.dispatch(makeRequest('plane.searchWorkItems', { query: '' }))

    expect(response.ok).toBe(false)
    expect(runtime.planeSearchWorkItems).not.toHaveBeenCalled()
  })

  it('routes Plane metadata requests to the runtime server', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeListProjects: vi.fn().mockResolvedValue([{ id: 'proj-1' }]),
      planeListStates: vi.fn().mockResolvedValue([{ id: 'state-1' }]),
      planeListLabels: vi.fn().mockResolvedValue([{ id: 'label-1' }]),
      planeListMembers: vi.fn().mockResolvedValue([{ id: 'user-1' }])
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    await dispatcher.dispatch(makeRequest('plane.listProjects', { workspaceId: 'ws-1' }))
    await dispatcher.dispatch(
      makeRequest('plane.listStates', { projectId: 'proj-1', workspaceId: 'ws-1' })
    )
    await dispatcher.dispatch(
      makeRequest('plane.listLabels', { projectId: 'proj-1', workspaceId: 'ws-1' })
    )
    await dispatcher.dispatch(makeRequest('plane.listMembers', { workspaceId: 'ws-1' }))

    expect(runtime.planeListProjects).toHaveBeenCalledWith('ws-1', { includeArchived: undefined })
    expect(runtime.planeListStates).toHaveBeenCalledWith('proj-1', 'ws-1')
    expect(runtime.planeListLabels).toHaveBeenCalledWith('proj-1', 'ws-1')
    expect(runtime.planeListMembers).toHaveBeenCalledWith('ws-1', undefined)
  })

  // ORCA-371: the phone renders id and displayName; an email the client never
  // reads has no business on the wire, however private the channel is.
  it('publishes only id and displayName for plane.listMembers', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeListMembers: vi
        .fn()
        .mockResolvedValue([
          { id: 'user-1', displayName: 'Ada', email: 'ada@example.com', avatarUrl: 'https://a/ada' }
        ])
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    const response = await dispatcher.dispatch(
      makeRequest('plane.listMembers', { workspaceId: 'ws-1' })
    )

    expect(response.ok).toBe(true)
    expect(response.ok && response.result).toEqual([{ id: 'user-1', displayName: 'Ada' }])
  })

  // ORCA-140: the CLI decides whether archived projects are in scope, so the
  // choice has to survive the RPC boundary instead of being dropped there.
  it('threads includeArchived through plane.listProjects', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      planeListProjects: vi.fn().mockResolvedValue([])
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: PLANE_METHODS })

    await dispatcher.dispatch(
      makeRequest('plane.listProjects', { workspaceId: 'all', includeArchived: false })
    )
    await dispatcher.dispatch(
      makeRequest('plane.listProjects', { workspaceId: 'all', includeArchived: true })
    )

    expect(runtime.planeListProjects).toHaveBeenNthCalledWith(1, 'all', { includeArchived: false })
    expect(runtime.planeListProjects).toHaveBeenNthCalledWith(2, 'all', { includeArchived: true })
  })
})
