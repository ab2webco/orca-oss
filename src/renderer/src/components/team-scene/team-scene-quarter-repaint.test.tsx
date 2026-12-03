// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOON } from '../../../../../resources/claude-plugins/orca-game/hooks/hd-daylight'
import { QUEST_SCENE } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/quest'
import type { GamePanelStyle } from '../../../../shared/orchestrator-game-panel'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { TeamSceneCanvas } from './TeamSceneCanvas'
import type { TeamScenePainter } from './team-scene-painter'
import { createPixelPainter } from './team-scene-pixel-painter'
import { useTeamScenePainter } from './use-team-scene-painter'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const COLORS = { attention: '#ff0001', done: '#00ff02', working: '#0000f3', risk: '#ffaa04' }
const INPUT: TeamSceneInput = {
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: { line: null },
  members: [
    {
      key: 'a',
      name: 'a',
      characterKey: null,
      activity: 'done',
      reportId: null,
      mergedPr: null,
      site: { stage: 0, broken: false }
    }
  ]
}

const context = new Proxy(
  {},
  {
    get: (_t, prop) =>
      prop === 'measureText'
        ? () => ({ width: 10 })
        : prop === 'createLinearGradient' || prop === 'createRadialGradient'
          ? () => ({ addColorStop() {} })
          : () => undefined,
    set: () => true
  }
) as CanvasRenderingContext2D

let root: Root
let host: HTMLDivElement
// Callbacks in the order they asked, run a frame at a time as a browser does.
let queued = new Map<number, FrameRequestCallback>()
let nextId = 0

const frame = (now: number): void => {
  const due = [...queued]
  queued = new Map()
  for (const [, cb] of due) {
    act(() => cb(now))
  }
}

function Stage(props: {
  style: GamePanelStyle
  onPainter: (painter: TeamScenePainter) => void
}): React.JSX.Element | null {
  const { painter } = useTeamScenePainter({
    style: props.style,
    scene: { id: null, extensions: [] },
    timezone: 'UTC'
  })
  if (painter) {
    props.onPainter(painter)
  }
  return painter ? <TeamSceneCanvas input={INPUT} painter={painter} leadLine={null} /> : null
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {}
      }) as unknown as MediaQueryList
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(349)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
  queued = new Map()
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    queued.set(++nextId, cb)
    return nextId
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    queued.delete(id)
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a Pixel stage across a quarter hour', () => {
  // Why (ORCA-1559): Pixel rebuilds its painter for the new light each quarter, and a canvas
  // zeroed for it showed one blank frame, which the E2E held-pose check read as a second pose.
  it('never shows a blank frame when the new light rebuilds its painter', () => {
    vi.setSystemTime(new Date('2026-12-03T12:44:30Z'))
    const painters = new Set<TeamScenePainter>()
    act(() => root.render(<Stage style="pixel" onPainter={(p) => painters.add(p)} />))
    const canvas = host.querySelector('canvas')!
    let now = 0
    for (let i = 0; i < 10; i++) {
      frame((now += 1000 / 60))
    }
    // A reader of the canvas on every frame, asking before the scene's next paint as the E2E's does.
    const widths: number[] = []
    const read = (): void => {
      widths.push(canvas.width)
      window.requestAnimationFrame(read)
    }
    window.requestAnimationFrame(read)
    frame((now += 1000 / 60))
    act(() => vi.advanceTimersByTime(60_000))
    for (let i = 0; i < 10; i++) {
      frame((now += 1000 / 60))
    }
    expect(painters.size, 'the quarter rebuilt no painter').toBe(2)
    expect(widths.length).toBeGreaterThan(5)
    expect(widths.filter((w) => w === 0)).toEqual([])
  })

  it('takes the new painter height when the style changes on the same canvas', () => {
    const pixel = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    act(() => root.render(<TeamSceneCanvas input={INPUT} painter={pixel} leadLine={null} />))
    const canvas = host.querySelector('canvas')!
    frame(16)
    expect(canvas.height).toBe(pixel.height)
    const taller: TeamScenePainter = { ...pixel, height: pixel.height + 40, dispose() {} }
    act(() => root.render(<TeamSceneCanvas input={INPUT} painter={taller} leadLine={null} />))
    frame(100)
    expect(host.querySelector('canvas')).toBe(canvas)
    expect(canvas.height).toBe(taller.height)
  })
})
