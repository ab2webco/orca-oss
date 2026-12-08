import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createSettingsSearchState,
  getComputerUseJumpSearchPlan,
  SETTINGS_SEARCH_DEBOUNCE_MS,
  shouldClearSettingsSearchOnSectionPick,
  type SettingsSearchState
} from './settings-search-state'

function createTestSearchState(): {
  getState: () => SettingsSearchState
  setState: (state: Partial<SettingsSearchState>) => void
} {
  let state = {} as SettingsSearchState
  const setState = (updates: Partial<SettingsSearchState>): void => {
    state = { ...state, ...updates }
  }
  state = createSettingsSearchState(setState)
  return { getState: () => state, setState }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('settings search state', () => {
  it('updates the search input immediately and debounces the applied filter', () => {
    vi.useFakeTimers()
    const store = createTestSearchState()

    store.getState().setSettingsSearchQuery('terminal')

    expect(store.getState().settingsSearchInputQuery).toBe('terminal')
    expect(store.getState().settingsSearchQuery).toBe('')

    vi.advanceTimersByTime(SETTINGS_SEARCH_DEBOUNCE_MS - 1)
    expect(store.getState().settingsSearchQuery).toBe('')

    vi.advanceTimersByTime(1)
    expect(store.getState().settingsSearchQuery).toBe('terminal')
  })

  it('clears settings search immediately and cancels pending debounce work', () => {
    vi.useFakeTimers()
    const store = createTestSearchState()
    store.setState({ settingsSearchInputQuery: 'terminal', settingsSearchQuery: 'terminal' })

    store.getState().setSettingsSearchQuery('agents')
    vi.advanceTimersByTime(SETTINGS_SEARCH_DEBOUNCE_MS - 1)
    store.getState().setSettingsSearchQuery('')

    expect(store.getState().settingsSearchInputQuery).toBe('')
    expect(store.getState().settingsSearchQuery).toBe('')

    vi.advanceTimersByTime(SETTINGS_SEARCH_DEBOUNCE_MS)
    expect(store.getState().settingsSearchQuery).toBe('')
  })

  it('clears on a section pick while the typed query still waits for the debounce (ORCA-1640)', () => {
    vi.useFakeTimers()
    const store = createTestSearchState()

    store.getState().setSettingsSearchQuery('quick commands')

    expect(store.getState().settingsSearchQuery).toBe('')
    expect(shouldClearSettingsSearchOnSectionPick(store.getState())).toBe(true)
  })

  it('clears on a section pick once the query has applied, and not with an empty search', () => {
    expect(
      shouldClearSettingsSearchOnSectionPick({
        settingsSearchInputQuery: 'terminal',
        settingsSearchQuery: 'terminal'
      })
    ).toBe(true)
    expect(
      shouldClearSettingsSearchOnSectionPick({
        settingsSearchInputQuery: '  ',
        settingsSearchQuery: '  '
      })
    ).toBe(false)
  })
})

describe('Browser pane jump to Computer Use', () => {
  it('cancels a typed query still waiting for the debounce and reruns the jump', () => {
    vi.useFakeTimers()
    const store = createTestSearchState()
    store.getState().setSettingsSearchQuery('quick commands')

    const plan = getComputerUseJumpSearchPlan(store.getState())
    if (plan.clearSearch) {
      store.getState().setSettingsSearchQuery('')
    }
    vi.advanceTimersByTime(SETTINGS_SEARCH_DEBOUNCE_MS)

    expect(plan).toEqual({ clearSearch: true, bumpJumpTick: true })
    expect(store.getState().settingsSearchInputQuery).toBe('')
    expect(store.getState().settingsSearchQuery).toBe('')
  })

  it('lets the cleared applied query rerun the jump, and bumps the tick with nothing to clear', () => {
    expect(
      getComputerUseJumpSearchPlan({
        settingsSearchInputQuery: 'browser',
        settingsSearchQuery: 'browser'
      })
    ).toEqual({ clearSearch: true, bumpJumpTick: false })
    expect(
      getComputerUseJumpSearchPlan({ settingsSearchInputQuery: '', settingsSearchQuery: '' })
    ).toEqual({ clearSearch: false, bumpJumpTick: true })
    expect(
      getComputerUseJumpSearchPlan({ settingsSearchInputQuery: '  ', settingsSearchQuery: '  ' })
    ).toEqual({ clearSearch: false, bumpJumpTick: true })
  })
})
