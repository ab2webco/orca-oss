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
import type { Scene3dStewardSays } from './team-scene3d-steward-actor'

type Line = { speech: TeamSceneSpeech; height: number }
const keyOf = (l: Line | null) =>
  l ? `${l.height}|${l.speech.text}|${l.speech.anchor.x}|${l.speech.anchor.top}` : ''

// Why kept from the top and never below the feet: a bubble sits above its anchor, its stem on it.
const ROOM = 72
export const scene3dLineAnchorOf = (said: Scene3dStewardSays): { x: number; top: number } => ({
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

const NONE: readonly TeamSceneRect[] = []

/**
 * The steward's line as the 2D scenes' bubble, over its head, and the camera buttons. The line
 * keeps clear of the buttons; where it finds no spot clear of them, they yield while it speaks,
 * unless one holds focus.
 */
export function Scene3dStewardLine(props: {
  line: Line | null
  width: number
  camera: { mode: DioramaCameraMode; setMode: (mode: DioramaCameraMode) => void }
  /** Off on a compact strip, where the whole stage shows and there is no room for them. */
  cameraButtons?: boolean
}): React.JSX.Element {
  const { line, width, camera, cameraButtons = true } = props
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
          speeches={[line.speech]}
          width={width}
          height={line.height}
          obstacles={yields || !cameraButtons ? NONE : controls}
          // Why only while the buttons show: laid out without them, its report says nothing of them.
          onUnplaced={(keys) => (yields ? undefined : setCrowded(keys.length > 0 ? key : ''))}
        />
      ) : null}
      {cameraButtons ? (
        <DioramaCameraButtons
          rowRef={row}
          mode={camera.mode}
          setMode={camera.setMode}
          yields={yields}
          onFocusWithin={setFocused}
        />
      ) : null}
    </>
  )
}
