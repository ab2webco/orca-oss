import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { teamDioramaLayoutOf } from '../../../../shared/team-scene/team-diorama-layout'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { DIORAMA_CAMERA_BAND } from './DioramaCameraButtons'
import { dioramaViewsOf } from './team-diorama-read'
import { dioramaStage } from './team-diorama-stage'
import { dioramaView } from './team-diorama-view'

// ORCA-1692: Jev's line over its tower went under Follow the lead / Show all at the scene's top.
const LINE = 'Two members wait on review.'
const input: TeamSceneInput = {
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: { line: LINE },
  members: ['a', 'b'].map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: 'working' as const,
    reportId: null,
    mergedPr: null,
    site: { stage: 2, broken: false }
  }))
}
const layout = teamDioramaLayoutOf([
  {
    key: '',
    name: '',
    home: true,
    reachable: true,
    members: ['a', 'b'],
    cap: null,
    taken: 0
  }
])

/** The px from the canvas top to the top of Jev's line while it shows, at each frame drawn. */
function lineTops(width: number): number[] {
  let camera: THREE.OrthographicCamera | null = null
  let scene: THREE.Scene | null = null
  const renderer = {
    shadowMap: { enabled: false },
    setPixelRatio: vi.fn(),
    clearDepth: vi.fn(),
    setClearColor: vi.fn(),
    setSize: vi.fn(),
    render: (s: THREE.Scene, c: THREE.Camera) => {
      scene = s
      camera = c as THREE.OrthographicCamera
    }
  } as unknown as THREE.WebGLRenderer
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  const stage = dioramaStage(renderer, {
    width,
    dark: true,
    status: {
      attention: '#e40014',
      done: '#15803d',
      working: '#0369a1',
      risk: '#b45309'
    },
    input,
    layout,
    views: dioramaViewsOf(input),
    cues: [{ kind: 'talk', key: 'advisor', tone: 'note', start: 0, until: 6 }],
    lite: true,
    pace: 'normal',
    view: dioramaView(),
    covered: DIORAMA_CAMERA_BAND
  })
  const tops: number[] = []
  for (let t = 0.5; t < 5.5; t += 0.5) {
    stage.draw(t)
    let label: THREE.Sprite | null = null
    scene!.traverse((o) => {
      if (o instanceof THREE.Sprite && o.visible && o.center.y === 0) {
        label = o
      }
    })
    if (label) {
      const sprite = label as THREE.Sprite
      const top = sprite.position
        .clone()
        .setY(sprite.position.y + sprite.scale.y)
        .project(camera!)
      tops.push(((1 - top.y) / 2) * stage.height)
    }
  }
  vi.unstubAllGlobals()
  return tops
}

describe("Jev's line in Figures", () => {
  it.each([220, 350, 880])('stays under the camera buttons at %i px', (width) => {
    const tops = lineTops(width)
    expect(tops.length).toBeGreaterThan(0)
    for (const top of tops) {
      expect(top).toBeGreaterThanOrEqual(DIORAMA_CAMERA_BAND - 0.5)
    }
  })
})
