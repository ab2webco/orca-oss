// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamProjectLead } from '@/components/team-sidebar/team-project-lead'

const state = { activeWorktreeId: 'wt-1', activeGroupIdByWorktree: { 'wt-1': 'group-1' } }
vi.mock('@/store', () => ({
  useAppStore: (select: (s: typeof state) => unknown) => select(state)
}))
const launchAgentInNewTab = vi.fn((_args: unknown) => ({ tabId: 'tab-new' }))
vi.mock('@/lib/launch-agent-in-new-tab', () => ({
  launchAgentInNewTab: (args: unknown) => launchAgentInNewTab(args)
}))
let projectLead: TeamProjectLead = { kind: 'none' }
vi.mock('@/components/team-sidebar/team-project-lead', () => ({
  useWorktreeProjectName: () => 'orca-oss',
  useTeamProjectLead: () => projectLead
}))
vi.mock('@/components/team-sidebar/TeamSidebarLeads', () => ({
  selectTeamSidebarLead: vi.fn()
}))
const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

import { useStartTeam } from './use-start-team'

const LEAD = {
  key: 'runtime:env-mini:term_1',
  hostId: 'runtime:env-mini',
  handle: 'term_1',
  paneKey: 'tab-mini:1',
  worktreeId: 'wt-mini',
  label: 'Mochi',
  projectName: 'orca-oss',
  hostLabel: 'mac-mini',
  since: null,
  unproven: false,
  current: true,
  team: null
}

beforeEach(() => {
  launchAgentInNewTab.mockClear()
  toast.info.mockClear()
  toast.warning.mockClear()
  projectLead = { kind: 'none' }
})

describe('useStartTeam: one lead per project across hosts (ORCA-1783)', () => {
  it('refuses a second lead while the project lead runs on a paired host', () => {
    projectLead = { kind: 'lead', lead: LEAD }
    const start = renderHook(() => useStartTeam()).result.current!
    start('lead', null)
    expect(launchAgentInNewTab).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledWith(
      'orca-oss already has a lead on mac-mini',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Go to the lead' }) })
    )
  })

  it('refuses on a guess while a host has not answered, and starts when asked to anyway', () => {
    projectLead = { kind: 'unread', hosts: ['mac-mini'] }
    const start = renderHook(() => useStartTeam()).result.current!
    start('lead', null)
    expect(launchAgentInNewTab).not.toHaveBeenCalled()
    expect(toast.warning).toHaveBeenCalledTimes(1)
    start('lead', null, { anyway: true })
    expect(launchAgentInNewTab).toHaveBeenCalledTimes(1)
  })

  it('control: starts the lead when no host runs one, and setup is never refused', () => {
    const start = renderHook(() => useStartTeam()).result.current!
    start('lead', 'acct-1')
    expect(launchAgentInNewTab).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: '/orca-game:lead', claudeAccountId: 'acct-1' })
    )
    projectLead = { kind: 'lead', lead: LEAD }
    const again = renderHook(() => useStartTeam()).result.current!
    again('setup')
    expect(launchAgentInNewTab).toHaveBeenLastCalledWith(
      expect.objectContaining({ prompt: '/orca-game:setup' })
    )
  })
})
