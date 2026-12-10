import { describe, expect, it } from 'vitest'
import { resolveTeamSidebarView } from './team-sidebar-store'

describe('resolveTeamSidebarView', () => {
  it('opens on Team when a lead runs and on Workspaces when none does', () => {
    expect(resolveTeamSidebarView(null, true)).toBe('team')
    expect(resolveTeamSidebarView(null, false)).toBe('workspaces')
  })

  it('keeps the view the person picked on the rail', () => {
    expect(resolveTeamSidebarView('workspaces', true)).toBe('workspaces')
    expect(resolveTeamSidebarView('team', false)).toBe('team')
  })
})
