import { useAppStore } from '@/store'
import type { AppState } from '@/store'
import {
  ACTIVITY_BAR_SIDE_WIDTH,
  clampRightSidebarPanelWidth
} from '@/components/right-sidebar/right-sidebar-width'

/** The icon rail's width; it sits left of the sidebar panel, outside the panel's own widths. */
export const TEAM_SIDEBAR_RAIL_WIDTH_PX = 40

/** The rail shows whenever the sidebar is open; a surface placed beside the sidebar adds its width. */
export function teamSidebarRailOffsetPx(sidebarOpen: boolean): number {
  return sidebarOpen ? TEAM_SIDEBAR_RAIL_WIDTH_PX : 0
}

export function useTeamSidebarRailOffsetPx(): number {
  return useAppStore((s) => teamSidebarRailOffsetPx(s.sidebarOpen))
}

/** The work area beside the sidebar that a window must leave before the panel keeps its full width. */
const WORK_AREA_ROOM_PX = 320

export function teamSidebarPanelWidthPx(panelWidth: number, windowWidth: number | null): number {
  return windowWidth === null ||
    windowWidth >= panelWidth + TEAM_SIDEBAR_RAIL_WIDTH_PX + WORK_AREA_ROOM_PX
    ? panelWidth
    : panelWidth - TEAM_SIDEBAR_RAIL_WIDTH_PX
}

/** The panel's width with the right sidebar's room taken out of the window first. */
export function teamSidebarPanelWidthBesidePx(
  panelWidth: number,
  windowWidth: number | null,
  rightRoomPx: number
): number {
  return teamSidebarPanelWidthPx(
    panelWidth,
    windowWidth === null ? null : windowWidth - rightRoomPx
  )
}

/** The right sidebar's column width as the row lays it out; zero while it is closed. */
function rightSidebarRoomPx(
  state: Pick<AppState, 'rightSidebarOpen' | 'rightSidebarWidth' | 'activityBarPosition'>,
  windowWidth: number | null
): number {
  if (!state.rightSidebarOpen) {
    return 0
  }
  const bar = state.activityBarPosition === 'side' ? ACTIVITY_BAR_SIDE_WIDTH : 0
  return clampRightSidebarPanelWidth(state.rightSidebarWidth, windowWidth, bar) + bar
}

/** The sidebar panel's drawn width; the sidebar, the board and the dashboard drawer all read this one. */
export function useTeamSidebarPanelWidthPx(windowWidth: number | null): number {
  return useAppStore((s) =>
    teamSidebarPanelWidthBesidePx(s.sidebarWidth, windowWidth, rightSidebarRoomPx(s, windowWidth))
  )
}

/** What the open sidebar takes from the app row: the rail plus the panel at its drawn width. */
export function teamSidebarOccupiedWidthPx(
  sidebarOpen: boolean,
  panelWidth: number,
  windowWidth: number | null
): number {
  return sidebarOpen
    ? TEAM_SIDEBAR_RAIL_WIDTH_PX + teamSidebarPanelWidthPx(panelWidth, windowWidth)
    : 0
}

export function useTeamSidebarOccupiedWidthPx(windowWidth: number | null): number {
  const open = useAppStore((s) => s.sidebarOpen)
  const panel = useTeamSidebarPanelWidthPx(windowWidth)
  return open ? TEAM_SIDEBAR_RAIL_WIDTH_PX + panel : 0
}
