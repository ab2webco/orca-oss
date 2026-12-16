import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Keyboard, type KeyboardEvent } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

// Why a stand-in: react-native-webview ships native source; the scene band is not under test.
vi.mock('react-native-webview', async () => {
  const { createElement: h } = await import('react')
  return { WebView: () => h('div') }
})

import { TeamSheet } from './TeamSheet'
import type { TeamDrawerData } from './team-drawer-model'
import { button, NOW, safeArea, teamWith } from './team-sheet-render-fixtures'

const KEYBOARD = 336

type Listener = (event: KeyboardEvent) => void
const listeners = new Map<string, Set<Listener>>()

/** The platform's keyboard: react-native-web's never fires, so the test plays the phone's events. */
const keyboard = (name: string, height: number): void =>
  act(() =>
    listeners
      .get(name)
      ?.forEach((one) => one({ endCoordinates: { height } } as unknown as KeyboardEvent))
  )

const composer = (): HTMLElement =>
  document.body.querySelector<HTMLElement>('[aria-label="Your message to the team"]')!

/** How far above the sheet's bottom edge an element sits: the bottom padding of every box around it. */
const raisedBy = (element: HTMLElement): number => {
  let total = 0
  for (let at: HTMLElement | null = element; at; at = at.parentElement) {
    total += Number.parseFloat(getComputedStyle(at).paddingBottom) || 0
  }
  return total
}

type Layout = (event: { nativeEvent: { layout: { height: number } } }) => void
const scroller = (): HTMLElement & { __reactLayoutHandler: Layout } =>
  document.body.querySelector('[data-testid="team-sheet-scroll"]')!

describe("TeamSheet's keyboard (ORCA-1765)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    listeners.clear()
    vi.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: Listener) => {
      const set = listeners.get(name) ?? new Set<Listener>()
      set.add(listener)
      listeners.set(name, set)
      return { remove: () => set.delete(listener) }
    }) as unknown as typeof Keyboard.addListener)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
  })

  const render = (team: TeamDrawerData, open: boolean): void =>
    act(() =>
      root.render(
        <SafeAreaProvider initialMetrics={safeArea}>
          <TeamSheet
            open={open}
            onOpenChange={vi.fn()}
            team={team}
            now={NOW}
            hostName="m1"
            onOpenLink={() => {}}
            onOpenTerminal={vi.fn()}
          />
        </SafeAreaProvider>
      )
    )
  const thread = (): void => {
    render(teamWith({ questions: [], post: vi.fn(async () => {}) }), true)
    act(() => button('Thread').click())
  }

  it('raises the Thread composer above the keyboard while it is open, and lowers it after', () => {
    thread()
    const resting = raisedBy(composer())
    expect(resting).toBeLessThan(KEYBOARD)

    keyboard('keyboardDidShow', KEYBOARD)
    expect(raisedBy(composer())).toBeGreaterThanOrEqual(KEYBOARD)

    keyboard('keyboardDidHide', 0)
    expect(raisedBy(composer())).toBe(resting)
  })

  it("raises the command dock too, but leaves the peek alone for the terminal's keyboard", () => {
    const sendAction = vi.fn(async () => ({ outcome: 'sent' as const }))
    render(teamWith({ questions: [], sendAction }), true)
    const dock = document.body.querySelector<HTMLElement>('[data-testid="team-sheet-dock"]')!
    keyboard('keyboardDidShow', KEYBOARD)
    expect(raisedBy(dock)).toBeGreaterThanOrEqual(KEYBOARD)

    render(teamWith({ questions: [], sendAction }), false)
    expect(raisedBy(button('Open Team, 2 working · 4 members'))).toBeLessThan(KEYBOARD)
  })

  it('keeps the bottom post in view when the keyboard shortens the Thread', () => {
    thread()
    const scroll = vi.fn()
    Object.assign(scroller(), { scroll })
    act(() =>
      scroller().__reactLayoutHandler({
        nativeEvent: { layout: { height: 600 } }
      })
    )
    expect(scroll).not.toHaveBeenCalled()

    act(() =>
      scroller().__reactLayoutHandler({
        nativeEvent: { layout: { height: 264 } }
      })
    )
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ top: 600 - 264 }))
  })
})
