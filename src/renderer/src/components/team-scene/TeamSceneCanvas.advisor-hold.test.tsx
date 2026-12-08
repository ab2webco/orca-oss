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
// Logged from this long before Ada is answered, as the E2E starts its log before its seed lands.
const BEFORE_ANSWER_MS = 600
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
// Where the merge queue saw it: a 324 px stage, Jev's bubble 65 px wide.
let stage = 324
let jevWidth = (_line: string): number => 65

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
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => stage)
  // The lead's bubble measures 91 px with "Exec command".
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.sceneBubble === 'lead' ? 91 : jevWidth(this.textContent ?? '')
    }
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(25)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform() {}
  } as unknown as CanvasRenderingContext2D)
})

afterEach(() => {
  frame = null
  stage = 324
  jevWidth = () => 65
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
  run(turnAfterMs - BEFORE_ANSWER_MS)
  const shown = () =>
    host.querySelector<HTMLElement>('[data-scene-bubble="advisor"]')?.style.visibility === 'visible'
  const log = [{ at: now, shown: shown() }]
  const track = (): void => {
    if (shown() !== log.at(-1)!.shown) {
      log.push({ at: now, shown: shown() })
    }
  }
  run(BEFORE_ANSWER_MS, track)
  // Ada is answered while the lead is still on its way, so it turns home past Jev again.
  render(team(false, 'Watch · 5'))
  run(5500, track)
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

// ORCA-1628: at the 219 px panel Jev's short line came back from its hold, and the answer's wider
// line lost the spot 238 ms later. Once back, it now keeps its spot and the lead's bubble gives way.
it("keeps Jev's bubble on once it is back, when its line widens as Ada is answered", () => {
  stage = 219
  // "Watch · 5" measures 66 px, "Watch" 42 px, as the E2E's lines do.
  jevWidth = (line) => 12 + 6 * line.length
  const flashes: Record<number, string[]> = {}
  for (let turn = 2600; turn <= 3100; turn += 50) {
    const { flashes: one, home } = walkHome(turn)
    if (one.length > 0) {
      flashes[turn] = one
    }
    expect(home, `Jev's bubble is back once the lead is home, turned at ${turn} ms`).toBe(true)
  }
  expect(flashes).toEqual({})
}, 120_000)

// ORCA-1628: looking ahead of the walking lead kept Jev's bubble off for 19.6 s while the lead went
// back and forth past it at the 219 px panel; main's hold keeps it off at most 5 s here.
it("keeps Jev's bubble off no longer than 5 s while the lead walks back and forth past it", () => {
  stage = 219
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  let now = 0
  let offSince: number | null = null
  let longest = 0
  const run = (ms: number, watch: boolean): void => {
    for (const end = now + ms; now < end; now += FRAME_MS) {
      act(() => {
        vi.advanceTimersByTime(FRAME_MS)
        frame?.(now)
      })
      const shown =
        host.querySelector<HTMLElement>('[data-scene-bubble="advisor"]')?.style.visibility ===
        'visible'
      if (!watch) {
        continue
      }
      if (!shown) {
        offSince ??= now
      } else if (offSince !== null) {
        longest = Math.max(longest, now - offSince)
        offSince = null
      }
    }
  }
  const render = (input: TeamSceneInput): void =>
    act(() =>
      root.render(<TeamSceneCanvas input={input} painter={painter} leadLine="Exec command" />)
    )
  render(team(false, 'Watch · 1'))
  run(8000, false)
  // Ada asks and is answered every 2.5 s; Jev says a new line every 5 s, so its bubble never fades.
  for (let t = 0; t < 30_000; t += 2500) {
    render(team((t / 2500) % 2 === 0, `Watch · ${(Math.floor(t / 5000) % 9) + 1}`))
    run(2500, true)
  }
  act(() => root.unmount())
  host.remove()
  expect(Math.max(longest, offSince === null ? 0 : now - offSince)).toBeLessThan(5000 + FRAME_MS)
}, 120_000)
