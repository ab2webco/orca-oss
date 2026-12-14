import { describe, expect, it } from 'vitest'
import {
  TEAM_SIDEBAR_RAIL_WIDTH_PX,
  teamSidebarOccupiedWidthPx,
  teamSidebarPanelWidthBesidePx,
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

describe('teamSidebarOccupiedWidthPx', () => {
  it('counts the rail beside the panel, as the row lays them out', () => {
    // Why 768: the right sidebar measured the left as 280 and left the tabs 98 px.
    expect(teamSidebarOccupiedWidthPx(true, 280, 768)).toBe(280 + TEAM_SIDEBAR_RAIL_WIDTH_PX)
    expect(teamSidebarOccupiedWidthPx(true, 280, 390)).toBe(280)
    expect(teamSidebarOccupiedWidthPx(false, 280, 768)).toBe(0)
  })
})

describe('teamSidebarPanelWidthBesidePx', () => {
  it('gives the rail its width back when the right sidebar leaves the work area too little', () => {
    // Why 768 and 351: both sidebars open kept a ~137 px work column before the rail (ORCA-1163).
    expect(teamSidebarPanelWidthBesidePx(280, 768, 351)).toBe(280 - TEAM_SIDEBAR_RAIL_WIDTH_PX)
    expect(teamSidebarPanelWidthBesidePx(280, 1440, 351)).toBe(280)
    expect(teamSidebarPanelWidthBesidePx(280, 768, 0)).toBe(280)
  })
})
