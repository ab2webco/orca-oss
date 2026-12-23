import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { teamOffice3dLayoutOf } from '../../../../shared/team-scene/team-office3d-layout'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import { office3dStage } from './team-office3d-stage'

// ORCA-1334, ORCA-1342: the phone rebuilds the stage on every read, in a WebView with a hard
// memory cap, so every rebuild must free each texture it made.

const status = { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' }
const floor = (key: string, keys: string[]): TeamSceneFloor => ({
  key,
  host: key
    ? { kind: 'remote', name: key, environmentId: `env-${key}`, reachable: true }
    : { kind: 'local' },
  members: keys.map((paneKey) => ({ paneKey, decisions: [] }) as unknown as TeamMemberCard),
  cap: 5,
  running: keys.length,
  reachable: true,
  lead: key === '',
  taken: 0,
  free: 5 - keys.length
})
// Why a stand-in canvas: without a 2D canvas the screens, chips and lift make no texture.
const g = new Proxy({} as Record<string | symbol, unknown>, {
  get: (own, key) => (key in own ? own[key] : () => ({ width: 8, addColorStop: () => undefined }))
})
const canvas = { width: 0, height: 0, getContext: () => g }
// Why a probe: a texture's id counts every texture made, even one never hung in the scene.
const nextTextureId = () => {
  const probe = new THREE.Texture()
  probe.dispose()
  return probe.id
}
const rebuild = () => {
  const scenes: THREE.Scene[] = []
  const fake = {
    shadowMap: { enabled: false },
    setPixelRatio: vi.fn(),
    setClearColor: vi.fn(),
    setSize: vi.fn(),
    clear: vi.fn(),
    render: (scene: THREE.Scene) => scenes.push(scene)
  }
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  vi.stubGlobal('document', { createElement: () => canvas })
  const before = nextTextureId()
  try {
    const stage = office3dStage(fake as unknown as THREE.WebGLRenderer, {
      width: 350,
      dark: false,
      status,
      input: {
        lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
        advisor: null,
        members: [
          {
            key: 'a',
            name: 'a',
            characterKey: null,
            activity: 'working',
            reportId: null,
            mergedPr: null,
            site: { stage: 1, broken: false }
          }
        ]
      },
      layout: teamOffice3dLayoutOf([floor('', ['a']), floor('m2', [])], {
        steward: false,
        leadAdvisor: false
      }),
      pace: 'normal',
      words: { thisMachine: 'This Mac', offline: 'Offline' }
    })
    stage.draw(0)
    return { stage, scene: scenes[0]!, made: nextTextureId() - before - 1 }
  } finally {
    vi.unstubAllGlobals()
  }
}

describe('disposing the 3D Office stage', () => {
  it("frees every texture it made and the sun's shadow on each of two rebuilds, and keeps the shared ones", () => {
    // The first build also makes the module's shared textures, made once for every stage.
    rebuild().stage.dispose()
    let made = 0
    let freedOwn = 0
    for (let build = 0; build < 2; build++) {
      const { stage, scene, made: madeNow } = rebuild()
      const textures = new Set<THREE.Texture>()
      const suns: THREE.DirectionalLight[] = []
      scene.traverse((o) => {
        if (o instanceof THREE.DirectionalLight) {
          suns.push(o)
        }
        for (const material of [(o as THREE.Mesh).material ?? []].flat()) {
          for (const value of Object.values(material)) {
            if (value instanceof THREE.Texture) {
              textures.add(value)
            }
          }
        }
      })
      const freed = new Set<THREE.Texture>()
      for (const one of textures) {
        one.addEventListener('dispose', () => freed.add(one))
      }
      const own = [...textures].filter((one) => !one.userData.shared)
      expect(own.length).toBeGreaterThan(3)
      // Every texture this build made is its own and in its scene, so dispose can reach it.
      expect(madeNow).toBe(own.length)
      const sunGone = vi.spyOn(suns[0]!, 'dispose')
      stage.dispose()
      expect(own.filter((one) => !freed.has(one))).toEqual([])
      expect([...freed].filter((one) => one.userData.shared)).toEqual([])
      expect(sunGone).toHaveBeenCalled()
      made += madeNow
      freedOwn += freed.size
    }
    expect(freedOwn).toBe(made)
  })
})
