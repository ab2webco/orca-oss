import React from 'react'
import { useTeamScenePainter } from '@/components/team-scene/use-team-scene-painter'
import { TeamScenePainterContext } from '@/components/team-scene/team-scene-painter-context'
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
