import { useEffect } from 'react'
import {
  scene3dStewardNote,
  scene3dStewardVisits
} from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { teamStewardVisitText } from '../team-panel/team-steward-text'
import { TeamSceneBubbles, type TeamSceneSpeech } from './TeamSceneBubbles'
import type { Scene3dStewardSays } from './team-scene3d-steward-actor'

export type Scene3dLine = { speech: TeamSceneSpeech; height: number }
const keyOf = (l: Scene3dLine | null) =>
  l ? `${l.height}|${l.speech.text}|${l.speech.anchor.x}|${l.speech.anchor.top}` : ''

// Why under the feet when the head is this near the top: a bubble is only placed above its anchor.
const ROOM = 72
export const scene3dLineAnchorOf = (said: Scene3dStewardSays): { x: number; top: number } => ({
  x: said.x,
  top: said.top >= ROOM ? said.top : said.feet + ROOM
})

// Why outside the scenes: a 3D scene opened just after a move must still visit it (ORCA-1386).
export const scene3dStewardKept = scene3dStewardVisits()

/** The panel's every read, whatever scene it shows, so a 3D scene opened next has its moves. */
export function useScene3dStewardNote(input: TeamSceneInput): void {
  useEffect(() => scene3dStewardNote(scene3dStewardKept, input, performance.now() / 1000), [input])
}

/** The steward's line after a frame; the old one when unchanged, as it is set every frame. */
export function scene3dLineNext(
  old: Scene3dLine | null,
  said: Scene3dStewardSays | null,
  height: number
) {
  const text = said ? teamStewardVisitText(said.move) : ''
  const anchor = said && scene3dLineAnchorOf(said)
  const next = anchor ? { speech: { key: 'steward', text, anchor, yields: true }, height } : null
  return keyOf(old) === keyOf(next) ? old : next
}

/** The steward's line as the 2D scenes' bubble, over its head. */
export function Scene3dStewardLine({ line, width }: { line: Scene3dLine | null; width: number }) {
  return line ? (
    <TeamSceneBubbles speeches={[line.speech]} width={width} height={line.height} />
  ) : null
}
