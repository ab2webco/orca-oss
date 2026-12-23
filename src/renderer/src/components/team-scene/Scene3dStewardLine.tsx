import React, { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  scene3dStewardRead,
  scene3dStewardVisits
} from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { teamStewardVisitText } from '../team-panel/team-steward-text'
import { DioramaCameraButtons } from './DioramaCameraButtons'
import { TeamSceneBubbles, type TeamSceneSpeech } from './TeamSceneBubbles'
import type { TeamSceneRect } from './team-scene-bubble-layout'
import type { DioramaCameraMode } from './team-diorama-view'
import type { Scene3dStewardSays } from './team-scene3d-steward-says'

type Line = { speeches: TeamSceneSpeech[]; height: number; avoid: readonly TeamSceneRect[] }
const keyOf = (l: Line | null) =>
  l
    ? `${l.height}|${l.speeches.map((s) => `${s.key}|${s.text}|${s.anchor.x}|${s.anchor.top}`).join('|')}|${l.avoid.map((r) => `${r.left},${r.top},${r.width},${r.height}`).join('|')}`
    : ''

const NONE: readonly TeamSceneRect[] = []

// Why kept from the top and never below the feet: a bubble sits above its anchor, its stem on it.
const ROOM = 72
export const scene3dLineAnchorOf = (
  said: Pick<Scene3dStewardSays, 'x' | 'top' | 'feet'>
): { x: number; top: number } => ({
  x: said.x,
  top: Math.min(Math.max(said.top, ROOM), said.feet)
})

/** The Orca steward in a 3D scene (ORCA-1386): its visits across stage rebuilds, and its line. */
export function useScene3dSteward() {
  const visits = useRef(scene3dStewardVisits()).current
  const [line, setLine] = useState<Line | null>(null)
  const read = useCallback(
    (input: TeamSceneInput, now: number) => scene3dStewardRead(visits, input, now),
    [visits]
  )
  // Why compared first: it runs every frame, and an unchanged line must not render the scene.
  // `lead` is the lead's own line on a visit, laid out with the steward's so neither covers the other.
  const show = useCallback(
    (
      said: Scene3dStewardSays | null,
      height: number,
      lead: TeamSceneSpeech | null = null,
      avoid: readonly TeamSceneRect[] = NONE
    ) => {
      const speeches: TeamSceneSpeech[] = [
        ...(said
          ? [
              {
                key: 'steward',
                text: teamStewardVisitText(said.move),
                anchor: scene3dLineAnchorOf(said),
                yields: true
              }
            ]
          : []),
        ...(lead ? [lead] : [])
      ]
      const next = speeches.length > 0 ? { speeches, height, avoid } : null
      setLine((old) => (keyOf(old) === keyOf(next) ? old : next))
    },
    []
  )
  return { visits, read, show, line }
}

/**
 * The steward's line, and the lead's on a visit, as the 2D scenes' bubbles, over its head, and the camera buttons. The line
 * keeps clear of the buttons; where it finds no spot clear of them, they yield while it speaks,
 * unless one holds focus.
 */
export function Scene3dStewardLine(props: {
  line: Line | null
  width: number
  camera: { mode: DioramaCameraMode; setMode: (mode: DioramaCameraMode) => void }
}): React.JSX.Element {
  const { line, width, camera } = props
  const row = useRef<HTMLDivElement>(null)
  const [controls, setControls] = useState<readonly TeamSceneRect[]>(NONE)
  // The line that found no spot clear of the buttons; any other line tries again first.
  const [crowded, setCrowded] = useState('')
  // Why: hiding a focused button would drop keyboard focus mid-visit, so a focused row never yields.
  const [focused, setFocused] = useState(false)
  const key = keyOf(line)
  const yields = line !== null && crowded === key && !focused
  // Why on width: the row's own width follows only its words and the scene's width.
  useLayoutEffect(() => {
    const el = row.current
    if (!el) {
      return
    }
    const rect = {
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight
    }
    setControls((old) =>
      old.length === 1 && JSON.stringify(old[0]) === JSON.stringify(rect) ? old : [rect]
    )
  }, [width])
  return (
    <>
      {line ? (
        <TeamSceneBubbles
          speeches={line.speeches}
          width={width}
          height={line.height}
          // Why the faces too: the lead's line covered the face of the member it talked to (owner).
          obstacles={yields ? line.avoid : [...controls, ...line.avoid]}
          // Why only while the buttons show: laid out without them, its report says nothing of them.
          onUnplaced={(keys) => (yields ? undefined : setCrowded(keys.length > 0 ? key : ''))}
        />
      ) : null}
      <DioramaCameraButtons
        rowRef={row}
        mode={camera.mode}
        setMode={camera.setMode}
        yields={yields}
        onFocusWithin={setFocused}
      />
    </>
  )
}
