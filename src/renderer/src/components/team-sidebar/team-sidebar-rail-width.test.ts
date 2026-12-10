import { describe, expect, it } from 'vitest'
import { TEAM_SIDEBAR_RAIL_WIDTH_PX, teamSidebarRailOffsetPx } from './team-sidebar-rail-width'

describe('teamSidebarRailOffsetPx', () => {
  it('matches the 40px rail of upstream 1.4.299', () => {
    expect(TEAM_SIDEBAR_RAIL_WIDTH_PX).toBe(40)
  })

  it('is the rail width while the sidebar is open and zero when it is closed', () => {
    expect(teamSidebarRailOffsetPx(true)).toBe(TEAM_SIDEBAR_RAIL_WIDTH_PX)
    expect(teamSidebarRailOffsetPx(false)).toBe(0)
  })
})
