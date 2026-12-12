// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createTestStore } from '@/store/slices/store-test-helpers'
import { requestAiVaultSearch, useAiVaultSearchRequests } from './ai-vault-search-request'

describe("the ported chat's /resume", () => {
  it('opens the AI Vault tab instead of a dialog upstream has and we do not', () => {
    const store = createTestStore()
    store.getState().openModal('agent-session-history', {
      worktreeId: 'wt-1',
      chatTabId: 'tab-1',
      initialQuery: 'flaky login'
    })
    expect(store.getState()).toMatchObject({
      activeModal: 'none',
      rightSidebarOpen: true,
      rightSidebarTab: 'vault'
    })
  })

  it('fills the search of a panel that mounts after the request, once', () => {
    requestAiVaultSearch('flaky login')
    const setQuery = vi.fn()
    const first = renderHook(() => useAiVaultSearchRequests(setQuery))
    expect(setQuery).toHaveBeenCalledExactlyOnceWith('flaky login')
    first.unmount()
    renderHook(() => useAiVaultSearchRequests(setQuery))
    expect(setQuery).toHaveBeenCalledOnce()
  })

  it('fills the search of a panel already open', () => {
    const setQuery = vi.fn()
    renderHook(() => useAiVaultSearchRequests(setQuery))
    act(() => requestAiVaultSearch('deploy'))
    expect(setQuery).toHaveBeenCalledExactlyOnceWith('deploy')
  })
})
