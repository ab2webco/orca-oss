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
