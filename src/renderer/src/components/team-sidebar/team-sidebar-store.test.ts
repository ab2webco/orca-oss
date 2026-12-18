import { describe, expect, it } from 'vitest'
import { resolveTeamSidebarView } from './team-sidebar-store'

describe('resolveTeamSidebarView', () => {
  it('opens on the one list, lead or not', () => {
    expect(resolveTeamSidebarView(null)).toBe('workspaces')
  })

  it('reads a saved or jumped-to Team as the one list that holds the team (ORCA-1783)', () => {
    expect(resolveTeamSidebarView('team')).toBe('workspaces')
    expect(resolveTeamSidebarView('workspaces')).toBe('workspaces')
  })

  it('keeps Machines, its own page', () => {
    expect(resolveTeamSidebarView('machines')).toBe('machines')
  })
})
