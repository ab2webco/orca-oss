import { describe, expect, it } from 'vitest'
import { TEAM_SIDEBAR_RAIL_WIDTH_PX, teamSidebarRailOffsetPx } from './team-sidebar-rail-width'

describe('teamSidebarRailOffsetPx', () => {
  it('matches the 40px rail of upstream 1.4.299', () => {
    expect(TEAM_SIDEBAR_RAIL_WIDTH_PX).toBe(40)
  })

  it('is the rail width while the Team sidebar is on and the sidebar is open', () => {
    expect(teamSidebarRailOffsetPx({ experimentalTeamSidebar: true }, true)).toBe(
      TEAM_SIDEBAR_RAIL_WIDTH_PX
    )
  })

  it('is zero with the setting off, unset, or the sidebar closed', () => {
    expect(teamSidebarRailOffsetPx({ experimentalTeamSidebar: false }, true)).toBe(0)
    expect(teamSidebarRailOffsetPx(null, true)).toBe(0)
    expect(teamSidebarRailOffsetPx({ experimentalTeamSidebar: true }, false)).toBe(0)
  })
})
