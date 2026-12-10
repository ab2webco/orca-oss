import { useAppStore } from '@/store'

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
