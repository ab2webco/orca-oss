// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const select = vi.fn()
vi.mock('./team-sidebar-follow', () => ({
  selectTeamSidebarRow: (...args: unknown[]) => select(...args)
}))
const app = {
  keybindings: {},
  activeModal: 'none',
  activeView: 'terminal',
  agentStatusByPaneKey: {},
  setSidebarOpen: vi.fn(),
  setActiveView: vi.fn()
}
vi.mock('@/store', () => ({
  useAppStore: Object.assign((pick: (s: unknown) => unknown) => pick(app), {
    getState: () => app
  })
}))
vi.mock('@/components/sidebar/sidebar-team-roster', () => ({
  useSidebarTeamRosterStore: { getState: () => ({ model: null }) }
}))
vi.mock('../../../../shared/keybindings', () => ({
  keybindingMatchesAction: (id: string) => id === 'team.goToLead'
}))
// Why: the open project's lead here, its second lead on a paired host, which the shortcut reaches next.
vi.mock('./use-team-sidebar-leads', () => ({
  useTeamSidebarLeadRowsStore: {
    getState: () => ({
      rows: [
        {
          key: 'runtime:m1:term_there',
          hostId: 'runtime:m1',
          handle: 'term_there',
          paneKey: 'tab-there:1',
          worktreeId: 'wt-there',
          label: 'Bruno',
          projectName: 'api-pagos-demo',
          hostLabel: 'm1',
          since: null,
          unproven: false,
          current: false,
          team: null,
          offline: false,
          secondLead: true
        }
      ]
    })
  }
}))

const { useTeamSidebarShortcuts } = await import('./use-team-sidebar-shortcuts')

// ORCA-1783: Go to lead opened a paired host's lead on the active host, where its workspace is not.
describe('Go to lead', () => {
  it("selects a paired host's lead with its host and name, as its row does", () => {
    renderHook(() => useTeamSidebarShortcuts())
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l' }))

    expect(select).toHaveBeenCalledWith({
      kind: 'lead',
      paneKey: 'tab-there:1',
      worktreeId: 'wt-there',
      executionHostId: 'runtime:m1',
      name: 'Bruno'
    })
  })
})
