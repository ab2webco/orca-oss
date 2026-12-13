import { createStore, type StoreApi } from 'zustand/vanilla'
import { afterEach, describe, expect, it } from 'vitest'
import type { AppState } from '../types'
import type { PlaneWorkItem } from '../../../../shared/plane-types'
import {
  createWorktreeNavHistorySlice,
  planeTaskForNavEntry,
  setWorktreeNavActivator,
  setWorktreeNavViewActivator
} from './worktree-nav-history'

function createHistoryStore(): StoreApi<AppState> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return createStore<any>()((set, get, api) => ({
    worktreesByRepo: { 'repo-1': [{ id: 'wt-1' }] },
    ...createWorktreeNavHistorySlice(
      set as Parameters<typeof createWorktreeNavHistorySlice>[0],
      get as Parameters<typeof createWorktreeNavHistorySlice>[1],
      api as Parameters<typeof createWorktreeNavHistorySlice>[2]
    )
  })) as unknown as StoreApi<AppState>
}

const item = { identifier: 'ORCA-1', workspaceId: 'w' } as unknown as PlaneWorkItem

describe('Plane task detail in back/forward history', () => {
  afterEach(() => {
    setWorktreeNavActivator(null)
    setWorktreeNavViewActivator(null)
  })

  it('goes back to a worktree and forward to the Plane task, replayed through the view activator', () => {
    const store = createHistoryStore()
    const replayed: unknown[] = []
    setWorktreeNavActivator(() => undefined)
    setWorktreeNavViewActivator((entry) => replayed.push(entry))
    store.getState().recordWorktreeVisit('wt-1')
    store.getState().recordPlaneTaskVisit(item)
    store.getState().goBackWorktree()
    expect(store.getState().worktreeNavHistoryIndex).toBe(0)
    store.getState().goForwardWorktree()
    expect(store.getState().worktreeNavHistoryIndex).toBe(1)
    expect(replayed).toHaveLength(1)
    expect(planeTaskForNavEntry(replayed[0] as string)?.item).toBe(item)
  })

  it('does not record the same Plane task twice in a row', () => {
    const store = createHistoryStore()
    store.getState().recordPlaneTaskVisit(item)
    store.getState().recordPlaneTaskVisit(item)
    expect(store.getState().worktreeNavHistory).toHaveLength(1)
  })
})
