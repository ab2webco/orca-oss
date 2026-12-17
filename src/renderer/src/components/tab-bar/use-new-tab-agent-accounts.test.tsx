// @vitest-environment happy-dom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { create } from 'zustand'

type Settings = {
  activeRuntimeEnvironmentId: string | null
  claudeManagedAccounts: { id: string }[]
  activeClaudeManagedAccountId: string | null
}

const store = create<{ settings: Settings; rateLimits: null }>(() => ({
  settings: {
    activeRuntimeEnvironmentId: null,
    claudeManagedAccounts: [],
    activeClaudeManagedAccountId: null
  },
  rateLimits: null
}))

vi.mock('@/store', () => ({
  useAppStore: (select: (state: unknown) => unknown) =>
    store((state) => select({ ...state, getKnownWorktreeById: () => ({ claudeAccountId: null }) }))
}))
vi.mock('@/hooks/useAgentDetectionTarget', () => ({
  useAgentDetectionTargetForWorktree: () => ({ kind: 'local' })
}))
vi.mock('@/runtime/web-runtime-session', () => ({ isWebRuntimeSessionActive: () => false }))
vi.mock('@/components/team-panel/use-team-panel-model', () => ({
  useTeamPanelMembers: () => []
}))
const fetchSnapshot = vi.fn(() => Promise.resolve(null))
vi.mock('@/runtime/runtime-provider-accounts-client', () => ({
  fetchProviderAccountsSnapshot: () => fetchSnapshot()
}))

import { managedAccountsKeyOf, useNewTabAgentAccounts } from './use-new-tab-agent-accounts'

afterEach(() => {
  cleanup()
  fetchSnapshot.mockClear()
})

describe('useNewTabAgentAccounts', () => {
  it('reads the accounts again when one is added or chosen in Settings, and not on other settings', async () => {
    renderHook(() => useNewTabAgentAccounts('wt-1'))
    await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledTimes(1))

    act(() => {
      store.setState((state) => ({
        settings: { ...state.settings, claudeManagedAccounts: [{ id: 'one' }] }
      }))
    })
    await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledTimes(2))

    act(() => {
      store.setState((state) => ({
        settings: { ...state.settings, activeClaudeManagedAccountId: 'one' }
      }))
    })
    await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledTimes(3))

    act(() => {
      store.setState((state) => ({ settings: { ...state.settings } }))
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchSnapshot).toHaveBeenCalledTimes(3)
  })

  it('keys the accounts by id and active pick, so a rename alone reads nothing', () => {
    expect(
      managedAccountsKeyOf({
        claudeManagedAccounts: [{ id: 'a' }, { id: 'b' }],
        activeClaudeManagedAccountId: 'b',
        codexManagedAccounts: [{ id: 'c' }],
        activeCodexManagedAccountId: null
      })
    ).toBe('a,b|b|c|')
    expect(managedAccountsKeyOf(null)).toBe('|||')
  })
})
