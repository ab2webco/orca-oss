import { useAppStore } from '@/store'
import type { GlobalSettings } from '../../../../shared/global-settings-types'

/** The icon rail's width; it sits left of the sidebar panel, outside the panel's own widths. */
export const TEAM_SIDEBAR_RAIL_WIDTH_PX = 40

export function teamSidebarRailOffsetPx(
  settings: Pick<GlobalSettings, 'experimentalTeamSidebar'> | null | undefined,
  sidebarOpen: boolean
): number {
  return sidebarOpen && settings?.experimentalTeamSidebar === true ? TEAM_SIDEBAR_RAIL_WIDTH_PX : 0
}

/** What a surface placed beside the sidebar must add to the sidebar's width. */
export function useTeamSidebarRailOffsetPx(): number {
  return useAppStore((s) => teamSidebarRailOffsetPx(s.settings, s.sidebarOpen))
}
