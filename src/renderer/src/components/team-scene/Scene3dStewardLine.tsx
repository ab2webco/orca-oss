import { useCallback, useState } from 'react'
import {
  scene3dStewardRead,
  scene3dStewardVisits,
  type Scene3dStewardVisits
} from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { teamStewardVisitText } from '../team-panel/team-steward-text'
import { TeamSceneBubbles, type TeamSceneSpeech } from './TeamSceneBubbles'
import type { Scene3dStewardSays } from './team-scene3d-steward-actor'

type Line = { speech: TeamSceneSpeech; height: number }
const keyOf = (l: Line | null) =>
  l ? `${l.height}|${l.speech.text}|${l.speech.anchor.x}|${l.speech.anchor.top}` : ''

// Why under the feet when the head is this near the top: a bubble is only placed above its anchor.
const ROOM = 72
export const scene3dLineAnchorOf = (said: Scene3dStewardSays): { x: number; top: number } => ({
  x: said.x,
  top: said.top >= ROOM ? said.top : said.feet + ROOM
})

// Why outside the component: remounted as a move arrived, it took that team as its opening one.
const kept = new Map<string, Scene3dStewardVisits>()

/** The Orca steward in a 3D scene (ORCA-1386): its visits across rebuilds and remounts, and its line. */
export function useScene3dSteward(scene: 'office' | 'figures') {
  const visits = kept.get(scene) ?? kept.set(scene, scene3dStewardVisits()).get(scene)!
  const [line, setLine] = useState<Line | null>(null)
  const read = useCallback(
    (input: TeamSceneInput, now: number) => scene3dStewardRead(visits, input, now),
    [visits]
  )
  // Why compared first: it runs every frame, and an unchanged line must not render the scene.
  const show = useCallback((said: Scene3dStewardSays | null, height: number) => {
    const text = said ? teamStewardVisitText(said.move) : ''
    const anchor = said && scene3dLineAnchorOf(said)
    const next = anchor ? { speech: { key: 'steward', text, anchor, yields: true }, height } : null
    setLine((old) => (keyOf(old) === keyOf(next) ? old : next))
  }, [])
  return { visits, read, show, line }
}

/** The steward's line as the 2D scenes' bubble, over its head. */
export function Scene3dStewardLine({ line, width }: { line: Line | null; width: number }) {
  return line ? (
    <TeamSceneBubbles speeches={[line.speech]} width={width} height={line.height} />
  ) : null
}
