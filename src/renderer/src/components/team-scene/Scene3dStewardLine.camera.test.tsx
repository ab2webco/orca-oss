// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Scene3dStewardLine } from './Scene3dStewardLine'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
const camera = { mode: 'lead' as const, setMode: () => {} }
// The row's size as m1 drew it: 175 px of buttons, 8 px in from the scene's top right corner.
const ROW = { width: 175, height: 24 }
let sceneWidth = 220

const render = (anchor: { x: number; top: number } | null): void => {
  const line = anchor
    ? {
        speeches: [
          {
            key: 'steward',
            text: 'Orca steward\n↑ Up to Opus 5.5 · high\nediting code',
            anchor,
            yields: true
          }
        ],
        height: 176,
        avoid: []
      }
    : null
  act(() => root.render(<Scene3dStewardLine line={line} width={sceneWidth} camera={camera} />))
}
const row = () => host.querySelector<HTMLElement>('[data-scene-controls]')!
const bubble = () => host.querySelector<HTMLElement>('[data-scene-bubble="steward"]')

beforeEach(() => {
  const isRow = (el: HTMLElement) => el.hasAttribute('data-scene-controls')
  // happy-dom has no layout: the bubble measures 170 by 39 px, two lines at its cap, as on m1.
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(
    function (this: HTMLElement) {
      return isRow(this) ? ROW.width : 169
    }
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
    function (this: HTMLElement) {
      return isRow(this) ? ROW.height : 39
    }
  )
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(
    function (this: HTMLElement) {
      return isRow(this) ? sceneWidth - 8 - ROW.width : 0
    }
  )
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(
    function (this: HTMLElement) {
      return isRow(this) ? 8 : 0
    }
  )
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const overlapsRow = (el: HTMLElement): boolean => {
  const [left, top] = [Number.parseFloat(el.style.left), Number.parseFloat(el.style.top)]
  const rowLeft = sceneWidth - 8 - ROW.width
  return left < rowLeft + ROW.width && rowLeft < left + 170 && top < 8 + ROW.height && 8 < top + 39
}

describe('the steward line and the 3D camera buttons (ORCA-1509)', () => {
  // On m1 at the 220 px panel the line's top corner sat under Follow the lead.
  it('at the 220 px panel the buttons yield while the steward speaks, and come back after', () => {
    sceneWidth = 220
    render(null)
    expect(row().dataset.sceneControls).toBe('shown')
    render({ x: 92, top: 72 })
    expect(bubble()!.style.visibility).toBe('visible')
    expect(row().dataset.sceneControls).toBe('yield')
    expect(row().className).toContain('invisible')
    render(null)
    expect(bubble()).toBeNull()
    expect(row().dataset.sceneControls).toBe('shown')
  })

  it('on a wide panel the line steps clear of the buttons, which stay', () => {
    sceneWidth = 880
    render({ x: 120, top: 72 })
    expect(bubble()!.style.visibility).toBe('visible')
    expect(overlapsRow(bubble()!)).toBe(false)
    expect(row().dataset.sceneControls).toBe('shown')
  })

  // Why yield here too: aside, its stem would leave the bubble before reaching the steward.
  it('on a wide panel with the steward under the buttons, they yield as well', () => {
    sceneWidth = 880
    render({ x: 760, top: 72 })
    expect(bubble()!.style.visibility).toBe('visible')
    expect(row().dataset.sceneControls).toBe('yield')
  })

  it('a steward low enough under the buttons keeps them, its line between', () => {
    sceneWidth = 220
    render({ x: 92, top: 120 })
    expect(bubble()!.style.visibility).toBe('visible')
    expect(overlapsRow(bubble()!)).toBe(false)
    expect(row().dataset.sceneControls).toBe('shown')
  })

  it('a row holding keyboard focus never yields; the line waits instead', () => {
    sceneWidth = 220
    render(null)
    act(() => row().querySelector('button')!.focus())
    render({ x: 92, top: 72 })
    expect(row().dataset.sceneControls).toBe('shown')
    expect(document.activeElement?.closest('[data-scene-controls]')).toBe(row())
    expect(bubble()!.style.visibility).toBe('hidden')
    act(() => (document.activeElement as HTMLElement).blur())
    expect(row().dataset.sceneControls).toBe('yield')
    expect(bubble()!.style.visibility).toBe('visible')
  })
})

describe('the 3D camera buttons over the scene in the dark theme (ORCA-1365)', () => {
  // Outline's dark fill was input/30, about 5% white, so figures showed through Follow the lead.
  it('draw on the opaque background surface, not the translucent outline fill', () => {
    sceneWidth = 880
    render(null)
    const buttons = [...row().querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['Follow the lead', 'Show all'])
    for (const button of buttons) {
      const classes = button.className.split(/\s+/)
      expect(classes).toContain('dark:bg-background')
      expect(classes).not.toContain('dark:bg-input/30')
      expect(classes).not.toContain('dark:hover:bg-input/50')
    }
  })
})
