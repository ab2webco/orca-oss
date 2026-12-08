import type { TeamSceneWorld } from '../../../../shared/team-scene/team-scene-director'
import type { TeamSceneActor } from '../../../../shared/team-scene/team-scene-types'
import type { TeamSceneSpeech } from './TeamSceneBubbles'
import type { TeamScenePainter } from './team-scene-painter'

/**
 * Where each speaker's bubble hangs, in scene px: its head, and the x it walks to, so a held bubble
 * stays off while a speaker on its way there would take its room (ORCA-1628).
 */
export function teamSceneSpeakerAnchors(
  world: TeamSceneWorld,
  actors: readonly TeamSceneActor[],
  painter: Pick<TeamScenePainter, 'headTop'>,
  stage: { width: number; height: number }
): Map<string, TeamSceneSpeech['anchor']> {
  return new Map(
    actors
      .filter((a) => a.role !== 'member')
      .map((a) => {
        const to = Math.min(1, Math.max(0, world.bodies.get(a.key)?.target.x ?? a.x))
        const top = painter.headTop(a.depth, stage.height)
        return [a.key, { x: a.x * stage.width, top, heading: to * stage.width }]
      })
  )
}
