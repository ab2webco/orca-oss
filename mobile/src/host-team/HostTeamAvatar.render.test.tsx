import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Why plain tags: the render runner has no native SVG; the rects themselves are under test.
vi.mock('react-native-svg', () => ({ default: 'svg', Rect: 'rect' }))

import type { TeamSceneBand } from '../team-drawer/team-scene-band'
import { hostPortraitSceneOf } from './host-team-portrait'
import { HostTeamAvatar } from './HostTeamAvatar'

const pixelScene = hostPortraitSceneOf(
  {
    kind: 'stage',
    art: { kind: 'pixel', sceneId: 'quest' },
    scenes: [],
    timezone: 'UTC'
  } as unknown as TeamSceneBand,
  Date.parse('2026-12-11T12:00:00Z')
)

describe('HostTeamAvatar', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("draws the character's sprite from the host's Pixel scene, as the desktop card does", () => {
    act(() => root.render(<HostTeamAvatar name="Juno" role="member" scene={pixelScene} />))

    expect(container.querySelectorAll('rect').length).toBeGreaterThan(5)
    expect(container.textContent).toBe('')
  })

  it("falls back to the name's initial when the host draws another style", () => {
    act(() => root.render(<HostTeamAvatar name="juno" role="member" scene={null} />))

    expect(container.querySelectorAll('rect')).toHaveLength(0)
    expect(container.textContent).toBe('J')
  })
})
