import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Keyboard, TextInput, type KeyboardEvent } from 'react-native'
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
import type { GameTeamPost } from '../../../src/shared/orchestrator-game-team-thread'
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

type Measure = (
  relativeTo: unknown,
  onSuccess: (x: number, y: number, width: number, height: number) => void,
  onFail: () => void
) => void
type FocusState = { currentlyFocusedInput: () => unknown }

/** Focuses `field` as the phone would report it: at `y`..`y + height` of the sheet's content. */
const focus = (field: HTMLElement, y: number, height = 40): void => {
  ;(TextInput.State as unknown as FocusState).currentlyFocusedInput = () => field
  const measureLayout: Measure = (_relativeTo, onSuccess) => onSuccess(0, y, 300, height)
  Object.assign(field, { measureLayout })
}

/** The sheet's scroll view as it lays out at `height`; returns the scroll position it was sent to. */
const layOut = (height: number): number | undefined => {
  act(() => scroller().__reactLayoutHandler({ nativeEvent: { layout: { height } } }))
  const calls = (scroller() as unknown as { scroll: ReturnType<typeof vi.fn> }).scroll.mock.calls
  return (calls.at(-1)?.[0] as { top: number } | undefined)?.top
}

const askPost: GameTeamPost = {
  id: 'ask',
  at: new Date(NOW - 60_000).toISOString(),
  author: { kind: 'member', ticket: 'ORCA-7' },
  ticket: 'ORCA-7',
  kind: 'question',
  subject: 'Question',
  body: 'Which port?',
  waiting: true,
  replyTo: null,
  failure: null,
  prs: []
}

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
    // Why: react-native-web's TextInput.State has no currentlyFocusedInput; the phone's always does.
    ;(TextInput.State as unknown as FocusState).currentlyFocusedInput = () => null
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
            pairedHosts={new Map()}
            onOpenPaired={vi.fn()}
            onPair={vi.fn()}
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

  it('scrolls a focused reply box in a Thread post back into view above the keyboard', () => {
    const team = teamWith({
      questions: [],
      post: vi.fn(async () => {}),
      reply: vi.fn(async () => {})
    })
    render(
      {
        ...team,
        inbox: {
          kind: 'ready',
          threads: { threads: [], waiting: [], answered: [] },
          team: { posts: [askPost], fromThreads: false }
        }
      },
      true
    )
    act(() => button('Thread').click())
    Object.assign(scroller(), { scroll: vi.fn() })
    focus(button('Your answer to ORCA-7'), 100)
    expect(layOut(600)).toBeUndefined()

    keyboard('keyboardDidShow', KEYBOARD)
    // Why 88: keeping the bottom post would scroll to 336 and leave the box above the view.
    expect(layOut(264)).toBe(100 - 12)
  })

  it('scrolls a focused Inbox answer box up out from under the keyboard', () => {
    render(teamWith(), true)
    Object.assign(scroller(), { scroll: vi.fn() })
    focus(button('Typed answer'), 500)
    expect(layOut(600)).toBeUndefined()

    keyboard('keyboardDidShow', KEYBOARD)
    expect(layOut(264)).toBe(500 + 40 + 12 - 264)
  })

  it('reveals a box focused while the keyboard is already up, and leaves the composer to the anchor', () => {
    render(teamWith(), true)
    Object.assign(scroller(), { scroll: vi.fn() })
    keyboard('keyboardDidShow', KEYBOARD)
    layOut(264)
    focus(button('Typed answer'), 400)
    // Why the same height: moving to another box shows the keyboard again but lifts nothing.
    keyboard('keyboardDidShow', KEYBOARD)
    expect(layOut(264)).toBe(400 + 40 + 12 - 264)

    render(teamWith({ questions: [], post: vi.fn(async () => {}) }), true)
    act(() => button('Thread').click())
    const fail: Measure = (_relativeTo, _onSuccess, onFail) => onFail()
    Object.assign(composer(), { measureLayout: fail })
    ;(TextInput.State as unknown as FocusState).currentlyFocusedInput = () => composer()
    layOut(600)
    expect(layOut(264)).toBe(600 - 264)
  })
})
