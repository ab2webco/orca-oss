import React from 'react'
import { useTeamScenePainter } from '@/components/team-scene/use-team-scene-painter'
import { TeamScenePainterContext } from '@/components/team-scene/team-scene-painter-context'
import { useTeamSceneStyle } from '@/components/team-scene/use-team-scene-style'
import {
  useSidebarTeamLook,
  useSidebarTeamRosterStore
} from '@/components/sidebar/sidebar-team-roster'
import type { GamePanelStyle } from '../../../../shared/orchestrator-game-panel'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

/** Faces draw with the scene's painter without its band: a member's Home and the left Team rows. */
export function AgentFacePainter({
  team,
  style,
  children
}: {
  team: TeamPanelGameModel
  style: GamePanelStyle
  children: React.ReactNode
}): React.JSX.Element {
  const { timezone = 'local', ...scene } = team.scene
  const { painter } = useTeamScenePainter({ style, scene, timezone })
  return (
    <TeamScenePainterContext.Provider value={painter}>{children}</TeamScenePainterContext.Provider>
  )
}

/**
 * The roster team's faces for a row drawn apart from its members' list, as the lead's own card row.
 * Why: without a painter the avatar falls back to an initial its status mark covers (ORCA-1783).
 */
export function SidebarTeamFaces({ children }: { children: React.ReactNode }): React.JSX.Element {
  const look = useSidebarTeamLook()
  const team = useSidebarTeamRosterStore((s) => s.team)
  const style = useTeamSceneStyle()
  return look === 'game' && team ? (
    <AgentFacePainter team={team} style={style}>
      {children}
    </AgentFacePainter>
  ) : (
    <>{children}</>
  )
}
