import { describe, expect, it } from 'vitest'
import {
  countActiveWorkspaceToggleFilters,
  type WorkspaceToggleFilterState
} from './workspace-toggle-filter-count'

const NONE: WorkspaceToggleFilterState = {
  showSleepingWorkspaces: true,
  hideDefaultBranchWorkspace: false,
  hideAutomationGeneratedWorkspaces: false,
  hideCliCreatedWorkspaces: false,
  hideDetachedHeadWorkspaces: false,
  hideWorkspacesFromOtherDevices: false,
  alwaysShowDefaultBranchWorkspace: true
}

describe('countActiveWorkspaceToggleFilters', () => {
  it('is zero at the defaults', () => {
    expect(countActiveWorkspaceToggleFilters(NONE)).toBe(0)
  })

  it('counts every hide row that is on', () => {
    expect(
      countActiveWorkspaceToggleFilters({
        ...NONE,
        showSleepingWorkspaces: false,
        hideDefaultBranchWorkspace: true,
        hideAutomationGeneratedWorkspaces: true,
        hideCliCreatedWorkspaces: true,
        hideDetachedHeadWorkspaces: true,
        hideWorkspacesFromOtherDevices: true
      })
    ).toBe(6)
  })

  it('counts the exemption switched off only during the sleeping sweep', () => {
    const off = { ...NONE, alwaysShowDefaultBranchWorkspace: false }
    expect(countActiveWorkspaceToggleFilters(off)).toBe(0)
    expect(countActiveWorkspaceToggleFilters({ ...off, showSleepingWorkspaces: false })).toBe(2)
  })
})
