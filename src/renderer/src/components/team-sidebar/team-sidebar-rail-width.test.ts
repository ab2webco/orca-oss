import { describe, expect, it } from 'vitest'
import {
  TEAM_SIDEBAR_RAIL_WIDTH_PX,
  teamSidebarPanelWidthPx,
  teamSidebarRailOffsetPx
} from './team-sidebar-rail-width'

describe('teamSidebarRailOffsetPx', () => {
  it('matches the 40px rail of upstream 1.4.299', () => {
    expect(TEAM_SIDEBAR_RAIL_WIDTH_PX).toBe(40)
  })

  it('is the rail width while the sidebar is open and zero when it is closed', () => {
    expect(teamSidebarRailOffsetPx(true)).toBe(TEAM_SIDEBAR_RAIL_WIDTH_PX)
    expect(teamSidebarRailOffsetPx(false)).toBe(0)
  })
})

describe('teamSidebarPanelWidthPx', () => {
  it('keeps the chosen panel width while the window has room for the work area', () => {
    expect(teamSidebarPanelWidthPx(280, 1440)).toBe(280)
    expect(teamSidebarPanelWidthPx(500, 1440)).toBe(500)
    expect(teamSidebarPanelWidthPx(280, null)).toBe(280)
  })

  it('gives the rail its width back from the panel in a narrow window, so the work area keeps its old room', () => {
    expect(teamSidebarPanelWidthPx(280, 390)).toBe(280 - TEAM_SIDEBAR_RAIL_WIDTH_PX)
    expect(teamSidebarPanelWidthPx(500, 600)).toBe(500 - TEAM_SIDEBAR_RAIL_WIDTH_PX)
  })
})
