import { useContext, useEffect, useRef } from 'react'
import { TeamScenePainterContext } from '../team-scene/team-scene-painter-context'
import type { TeamScenePortraitSubject } from '../team-scene/team-scene-painter'

const DEFAULT_SIZE = 38

/** V28's card face; `fallback` (or nothing) without a scene painter that can draw one. */
export function TeamCardFace({
  who,
  size = DEFAULT_SIZE,
  fallback = null
}: {
  who: TeamScenePortraitSubject
  /** Its side in px; the avatar's scale passes 20, 24 or 40. */
  size?: number
  fallback?: React.ReactNode
}): React.JSX.Element | null {
  const painter = useContext(TeamScenePainterContext)
  const ref = useRef<HTMLCanvasElement>(null)
  const { role, key, characterKey, name } = who
  useEffect(() => {
    const canvas = ref.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g || !painter?.portrait) {
      return
    }
    const ratio = window.devicePixelRatio || 1
    canvas.width = size * ratio
    canvas.height = size * ratio
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    g.clearRect(0, 0, size, size)
    painter.portrait(g, { role, key, characterKey, name }, size)
  }, [painter, role, key, characterKey, name, size])
  if (!painter?.portrait) {
    return <>{fallback}</>
  }
  return (
    <canvas
      ref={ref}
      data-team-face=""
      aria-hidden="true"
      className="shrink-0 rounded-[9px] bg-muted"
      style={{ width: size, height: size }}
    />
  )
}
