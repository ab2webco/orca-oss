// @vitest-environment happy-dom

import { act, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { TeamSceneOffice3d } from './TeamSceneOffice3d'

vi.mock('../../../../shared/team-scene/team-scene-floors', () => ({
  teamSceneFloorsOf: (m: { floors: unknown }) => m.floors
}))
vi.mock('../../../../shared/team-scene/team-scene-input', () => ({
  teamSceneInputOf: (m: { input: unknown }) => m.input
}))
const fake = {
  shadowMap: { enabled: false },
  setPixelRatio() {},
  setClearColor() {},
  setSize() {},
  clear() {},
  dispose() {},
  render: (_s: unknown, c: { updateMatrixWorld: () => void }) => c.updateMatrixWorld()
}
vi.mock('./team-diorama-stage', () => ({ dioramaRenderer: () => fake }))

const KEYS = ['a', 'b', 'c', 'd']
const member = (key: string, moved: boolean) => ({
  key,
  name: key,
  characterKey: null,
  activity: 'working',
  reportId: null,
  mergedPr: null,
  site: { stage: 1, broken: false },
  ...(moved ? { steward: { at: 5, lift: 'raise', to: 'Opus 5.5 · high', moment: 'edit' } } : {})
})
const model = (moved: boolean) =>
  ({
    advisor: null,
    floors: [
      {
        key: '',
        host: { kind: 'local' },
        members: KEYS.map((paneKey) => ({ paneKey, decisions: [] })),
        cap: 5,
        running: 4,
        reachable: true,
        lead: true,
        taken: 0,
        free: 1
      }
    ],
    input: {
      lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
      advisor: null,
      members: KEYS.map((k) => member(k, moved && k === 'c'))
    }
  }) as unknown as TeamPanelGameModel

afterEach(() => vi.unstubAllGlobals())

// Why remounted: on m1 the 3D canvas was made anew as the move arrived, and its first read took the
// moved team as the opening one, so the steward never came (ORCA-1386).
it('the steward visits a member moved while the 3D Office remounted', () => {
  let now = 1000
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('performance', { now: () => now })
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {}
  }))
  for (const name of ['ResizeObserver', 'IntersectionObserver']) {
    vi.stubGlobal(
      name,
      class {
        observe() {}
        disconnect() {}
      }
    )
  }
  // A three-line bubble at its 170 px cap in a 220 px panel.
  const size = (key: string, value: number) =>
    Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => value })
  size('clientWidth', 220)
  size('offsetWidth', 170)
  size('offsetHeight', 58)
  const office = (moved: boolean) => <TeamSceneOffice3d model={model(moved)} onNoWebgl={() => {}} />
  render(office(false)).unmount()
  const { container } = render(office(true))
  const shown: string[] = []
  for (let i = 0; i < 200; i++) {
    now += 40
    const run = frames.splice(0)
    act(() => run.forEach((f) => f(now)))
    const bubble = container.querySelector<HTMLElement>('[data-scene-bubble="steward"]')
    shown.push(bubble?.style.visibility ?? 'absent')
  }
  expect(shown).toContain('visible')
})
