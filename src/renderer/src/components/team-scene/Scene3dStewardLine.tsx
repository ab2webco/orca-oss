import React, { useCallback, useRef, useState } from 'react'
import {
  scene3dStewardRead,
  scene3dStewardVisits
} from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { teamStewardVisitText } from '../team-panel/team-steward-text'
import { TeamSceneBubbles, type TeamSceneSpeech } from './TeamSceneBubbles'
import type { Scene3dStewardSays } from './team-scene3d-steward-actor'
import { scene3dProbeRead } from './scene3d-steward-probe'

type Line = { speech: TeamSceneSpeech; height: number }
const keyOf = (l: Line | null) =>
  l ? `${l.height}|${l.speech.text}|${l.speech.anchor.x}|${l.speech.anchor.top}` : ''

// Why under the feet when the head is this near the top: a bubble is only placed above its anchor.
const ROOM = 72
export const scene3dLineAnchorOf = (said: Scene3dStewardSays): { x: number; top: number } => ({
  x: said.x,
  top: said.top >= ROOM ? said.top : said.feet + ROOM
})

/** The Orca steward in a 3D scene (ORCA-1386): its visits across stage rebuilds, and its line. */
export function useScene3dSteward() {
  const visits = useRef(scene3dStewardVisits()).current
  const [line, setLine] = useState<Line | null>(null)
  const read = useCallback(
    (input: TeamSceneInput, now: number) => {
      scene3dStewardRead(visits, input, now)
      scene3dProbeRead(visits.visits, now)
    },
    [visits]
  )
  // Why compared first: it runs every frame, and an unchanged line must not render the scene.
  const show = useCallback((said: Scene3dStewardSays | null, height: number) => {
    const text = said ? teamStewardVisitText(said.move) : ''
    const next = said
      ? {
          speech: { key: 'steward', text, anchor: scene3dLineAnchorOf(said), yields: true },
          height
        }
      : null
    setLine((old) => (keyOf(old) === keyOf(next) ? old : next))
  }, [])
  return { visits, read, show, line }
}

/** The steward's line as the 2D scenes' bubble, over its head. */
export function Scene3dStewardLine(props: {
  line: Line | null
  width: number
}): React.JSX.Element | null {
  const { line, width } = props
  return line ? (
    <TeamSceneBubbles speeches={[line.speech]} width={width} height={line.height} />
  ) : null
}
