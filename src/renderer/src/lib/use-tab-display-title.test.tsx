// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import type { TerminalTab } from '../../../shared/terminal-tab-types'
import { teamLocalHostLabel } from './team-local-host-label'
import { useTabDisplayTitle } from './use-tab-display-title'

const MEMBER_TITLE = 'Smith · ORCA-1012 · local'
const initial = useAppStore.getState()

const tabOf = (id: string, worktreeId: string, title = MEMBER_TITLE): TerminalTab =>
  ({ id, worktreeId, title, customTitle: null }) as unknown as TerminalTab

const titleOf = (tab: TerminalTab): string =>
  renderHook(() => useTabDisplayTitle(tab, null)).result.current

beforeEach(() => {
  // This window is a client of m1; wt-m1 is a worktree on m1, wt-here one on this machine.
  useAppStore.setState({
    activeWorktreeId: null,
    runtimeEnvironments: [{ id: 'env-m1', name: 'm1 box' }] as never,
    worktreesByRepo: {
      'repo-m1': [{ id: 'wt-m1', repoId: 'repo-m1', hostId: 'runtime:env-m1' }],
      'repo-here': [{ id: 'wt-here', repoId: 'repo-here', hostId: 'local' }]
    } as never
  })
})

afterEach(() => {
  useAppStore.setState(initial, true)
})

// ORCA-1833 (review C2): a paired host's member tab ends in its own `local`, which is that host.
describe("a game member's tab title", () => {
  it('names the paired host a mirrored member tab runs on, as Home does', () => {
    expect(titleOf(tabOf('web-terminal-tab-h1', 'wt-m1'))).toBe('Smith · ORCA-1012 · m1 box')
  })

  it("names this machine for a member tab of this machine's own", () => {
    expect(titleOf(tabOf('tab-1', 'wt-here'))).toBe(`Smith · ORCA-1012 · ${teamLocalHostLabel()}`)
  })

  it('leaves a mirrored tab that is no member tab as it is', () => {
    expect(titleOf(tabOf('web-terminal-tab-h2', 'wt-m1', 'zsh'))).toBe('zsh')
  })
})
