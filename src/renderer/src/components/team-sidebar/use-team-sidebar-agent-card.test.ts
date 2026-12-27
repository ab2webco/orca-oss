// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'

const CLARA = { kind: 'member' as const, paneKey: 'tab-clara:1', worktreeId: 'w-clara' }
const retry = vi.fn()
let source: unknown = { section: { kind: 'loading' }, retry: null }

vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) =>
    select({ getKnownWorktreeById: () => undefined, repos: [] })
}))
vi.mock('./use-team-sidebar-agent', () => ({ useTeamSidebarAgent: () => CLARA }))
vi.mock('@/components/team-panel/use-team-panel-model', () => ({
  useTeamPanelModel: () => source
}))

describe("a selected agent's card while its team is read", () => {
  it('says the team cannot be read, with its retry, instead of reading it forever', () => {
    source = { section: { kind: 'error', message: 'The host did not answer.' }, retry }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'error', agent: CLARA, retry })
  })

  it('reads as loading while the read is on its way', () => {
    source = { section: { kind: 'loading', team: true }, retry: null }
    const { result } = renderHook(() => useTeamSidebarAgentCard())
    expect(result.current).toEqual({ state: 'loading' })
  })
})
