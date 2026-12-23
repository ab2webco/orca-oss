import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { TeamSceneActor } from '../../../../shared/team-scene/team-scene-types'
import type { TeamScenePainter } from './team-scene-painter'

export type TeamSceneBox = { left: number; top: number; width: number; height: number }

// Why a share of the height: every style's figure is about this wide for its height.
const [HALF_WIDTH, MIN_HALF_PX] = [0.32, 8]

/** An actor's bounds on the stage: head to feet, about a body wide (ORCA-1219). */
export function teamSceneActorBox(
  a: Pick<TeamSceneActor, 'x' | 'depth' | 'jump'>,
  painter: Pick<TeamScenePainter, 'headTop' | 'feetAt'>,
  width: number,
  height: number
): TeamSceneBox {
  const top = painter.headTop(a.depth, height) - a.jump
  const feet = (painter.feetAt?.(a.depth, height) ?? height) - a.jump
  const half = Math.max(MIN_HALF_PX, (feet - top) * HALF_WIDTH)
  return { left: a.x * width - half, top, width: 2 * half, height: Math.max(0, feet - top) }
}

/** The member drawn under `point`: the frontmost whose box holds it, the nearest on a tie. */
export function teamSceneMemberAt(
  actors: readonly TeamSceneActor[],
  point: { x: number; y: number },
  boxOf: (a: TeamSceneActor) => TeamSceneBox
): string | null {
  const hits = actors.flatMap((a) => {
    if (a.role !== 'member') {
      return []
    }
    const box = boxOf(a)
    const inside =
      point.x >= box.left &&
      point.x <= box.left + box.width &&
      point.y >= box.top &&
      point.y <= box.top + box.height
    return inside ? [{ a, off: Math.abs(box.left + box.width / 2 - point.x) }] : []
  })
  hits.sort((p, q) => q.a.depth - p.a.depth || p.off - q.off)
  return hits[0]?.a.key ?? null
}

/** The member pointed at in the scene or in the Team list, so each lights the other. */
export const useTeamSceneHover = create<{
  key: string | null
  /** Whether the scene lit `key`, as opposed to the pointer on its row. */
  fromScene: boolean
  set: (key: string | null, from?: 'scene' | 'row') => void
}>((set) => ({
  key: null,
  fromScene: false,
  set: (key, from = 'row') => set({ key, fromScene: key !== null && from === 'scene' })
}))

/** What the scene says about a member under the pointer, and how to open it as its row does. */
export type TeamSceneWho = { title: string; detail: string; open: () => void }

/** A lit member's outline on the stage, in the working tone, a little outside its box. */
export function drawTeamSceneHighlight(
  g: CanvasRenderingContext2D,
  box: TeamSceneBox,
  color: string
): void {
  g.save()
  g.strokeStyle = color
  g.lineWidth = 2
  g.beginPath()
  g.roundRect(box.left - 2, box.top - 2, box.width + 4, box.height + 4, 6)
  g.stroke()
  g.restore()
}

/** A lit Team row: a bar and a tint in the ring's blue, kept on the hovered row too. */
export const TEAM_ROW_LIT_CLASS =
  'bg-status-info/15 hover:bg-status-info/15 shadow-[inset_3px_0_0_var(--status-info)]'

/** Whether `el`'s nearest scrolling box also holds a team scene, so scrolling it would move the scene. */
function scrollsWithScene(el: HTMLElement): boolean {
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(box).overflowY)) {
      return box.querySelector('[data-team-scene]') !== null
    }
  }
  return false
}

/** A Team row's half of the link: lit while its figure is pointed at, and lighting it on hover. */
export function useTeamSceneHoverRow<T extends HTMLElement = HTMLElement>(key: string) {
  const lit = useTeamSceneHover((s) => s.key === key)
  const litByScene = useTeamSceneHover((s) => s.key === key && s.fromScene)
  const set = useTeamSceneHover((s) => s.set)
  const row = useRef<T | null>(null)
  const hovered = useRef(false)
  // Why: a row unmounted under the pointer (a Now row that opens its member's Home) gets no
  // pointerleave, so its key stayed lit on the new Home's header and the left row (ORCA-1652).
  useEffect(
    () => () => {
      if (hovered.current && useTeamSceneHover.getState().key === key) {
        set(null)
      }
    },
    [key, set]
  )
  // Why: with seven rows the lit one sat below the fold, so a figure lit a row nobody saw (ORCA-1358).
  // Why not when the scene scrolls with it: on a Home that moved the scene out from under the pointer (ORCA-1652).
  useEffect(() => {
    const el = row.current
    if (litByScene && el && !scrollsWithScene(el)) {
      el.scrollIntoView?.({ block: 'nearest' })
    }
  }, [litByScene])
  return {
    lit,
    rowProps: {
      ref: row,
      'data-team-card-lit': lit ? '' : undefined,
      onPointerEnter: () => {
        hovered.current = true
        set(key)
      },
      onPointerLeave: () => {
        hovered.current = false
        if (useTeamSceneHover.getState().key === key) {
          set(null)
        }
      }
    }
  }
}

/**
 * Lets go of the steward's hover key when the team's steward goes: its face unmounts with no
 * pointerleave, and the key would stay lit (ORCA-1692).
 */
export function useTeamSceneStewardGone(hasSteward: boolean): void {
  useEffect(() => {
    if (!hasSteward && useTeamSceneHover.getState().key === 'steward') {
      useTeamSceneHover.getState().set(null)
    }
  }, [hasSteward])
}
