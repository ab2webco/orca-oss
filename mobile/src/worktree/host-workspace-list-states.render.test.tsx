import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Keyboard, type KeyboardEvent } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HostWorkspaceListStates } from './host-workspace-list-states'

type Listener = (event: KeyboardEvent) => void
const listeners = new Map<string, Set<Listener>>()

/** The platform's keyboard: react-native-web's never fires, so the test plays the phone's events. */
const keyboard = (name: string, height: number): void =>
  act(() =>
    listeners
      .get(name)
      ?.forEach((one) => one({ endCoordinates: { height } } as unknown as KeyboardEvent))
  )

const empty = (): HTMLElement =>
  document.body.querySelector<HTMLElement>('[data-testid="host-workspace-list-empty"]')!

describe('HostWorkspaceListStates with the keyboard up (ORCA-1765)', () => {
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

  it("centres a search's no-match message above the keyboard, and back down after", () => {
    act(() =>
      root.render(
        <HostWorkspaceListStates
          connState="connected"
          worktreesLoaded
          displayCount={0}
          sectionCount={0}
          catalogError={null}
          search="zz"
          activeFilterCount={0}
        />
      )
    )
    expect(empty().textContent).toBe('No matching worktrees')
    expect(Number.parseFloat(getComputedStyle(empty()).paddingBottom) || 0).toBe(0)

    keyboard('keyboardDidShow', 260)
    expect(Number.parseFloat(getComputedStyle(empty()).paddingBottom)).toBe(260)

    keyboard('keyboardDidHide', 0)
    expect(Number.parseFloat(getComputedStyle(empty()).paddingBottom) || 0).toBe(0)
  })
})
