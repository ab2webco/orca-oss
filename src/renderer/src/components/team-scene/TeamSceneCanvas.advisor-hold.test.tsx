// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { TeamSceneCanvas } from './TeamSceneCanvas'
import { createImagePainter } from './team-scene-image-painter'
import { teamSceneQuestArtOf } from './team-scene-quest-art'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// Why the Figures stage's own geometry: the flash depends on where the lead's bubble meets Jev's.
const figures = createImagePainter({
  art: { style: teamSceneQuestArtOf('figures'), images: new Map() },
  colors: { attention: '#ff0001', done: '#00ff02', working: '#0000f3', risk: '#ffaa04' },
  builds: 'castle'
})
const painter = { ...figures, paint: () => {} }
// A shown stretch shorter than this is a flash, as the advisor-bubble-hold E2E reads it.
const FLASH_MS = 300
const FRAME_MS = 1000 / 30
const team = (asks: boolean, line: string): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: { line },
  members: [
    {
      key: 'ada',
      name: 'Ada',
      characterKey: null,
      activity: asks ? 'needsYou' : 'working',
      reportId: null,
      mergedPr: null,
      site: { stage: 0, broken: false }
    }
  ]
})

let frame: FrameRequestCallback | null = null

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frame = cb
    return 1
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {}
      }) as unknown as MediaQueryList
  )
  // The stage and bubbles where the merge queue saw it: 324 px, Jev's 65 px, the lead's "Exec command".
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(324)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.sceneBubble === 'lead' ? 91 : 65
    }
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(25)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform() {}
  } as unknown as CanvasRenderingContext2D)
})

afterEach(() => {
  frame = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Each short stretch Jev's bubble showed as the lead turned home, in ms, and whether it shows once home. */
function walkHome(turnAfterMs: number): { flashes: string[]; home: boolean } {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  let now = 0
  const run = (ms: number, onFrame?: () => void): void => {
    for (const end = now + ms; now < end; now += FRAME_MS) {
      act(() => {
        vi.advanceTimersByTime(FRAME_MS)
        frame?.(now)
      })
      onFrame?.()
    }
  }
  const render = (input: TeamSceneInput): void =>
    act(() =>
      root.render(<TeamSceneCanvas input={input} painter={painter} leadLine="Exec command" />)
    )
  render(team(false, 'Watch · 1'))
  run(8000)
  // Ada asks, so the lead walks out to her past Jev, who says a line as it goes.
  render(team(true, 'Watch'))
  run(turnAfterMs)
  const shown = () =>
    host.querySelector<HTMLElement>('[data-scene-bubble="advisor"]')?.style.visibility === 'visible'
  const log = [{ at: now, shown: shown() }]
  // Ada is answered while the lead is still on its way, so it turns home past Jev again.
  render(team(false, 'Watch · 5'))
  run(5500, () => {
    if (shown() !== log.at(-1)!.shown) {
      log.push({ at: now, shown: shown() })
    }
  })
  const home = shown()
  act(() => root.unmount())
  host.remove()
  const flashes = log.flatMap((one, i) => {
    const next = log[i + 1]
    return one.shown && i > 0 && next && next.at - one.at < FLASH_MS
      ? [`${Math.round(one.at - log[0]!.at)}-${Math.round(next.at - log[0]!.at)} ms`]
      : []
  })
  return { flashes, home }
}

// ORCA-1628: in the merge queue Jev's bubble showed for 66 ms at 324 px. Its room had outlasted the
// 400 ms hold just as the lead, sent home, turned back and walked through it again.
it("keeps Jev's bubble off while the lead turns back toward it, at any moment of its walk out", () => {
  const flashes: Record<number, string[]> = {}
  for (let turn = 2700; turn <= 3500; turn += 25) {
    const { flashes: one, home } = walkHome(turn)
    if (one.length > 0) {
      flashes[turn] = one
    }
    expect(home, `Jev's bubble is back once the lead is home, turned at ${turn} ms`).toBe(true)
  }
  expect(flashes).toEqual({})
}, 120_000)
