// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNativeChatPlanMenu } from './use-native-chat-plan-menu'

const MENU_SCREEN = [
  'Would you like to proceed?',
  '❯ 1. Yes, and use auto mode',
  '  2. Yes, manually approve edits',
  '  3. Tell Claude what to change'
].join('\n')

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useNativeChatPlanMenu', () => {
  it('picks up the menu once the TUI has drawn it, and only while a plan card is up', () => {
    let screen = '❯ '
    const read = () => screen
    const { result, rerender } = renderHook(({ active }) => useNativeChatPlanMenu(active, read), {
      initialProps: { active: true }
    })
    expect(result.current.menu).toBeNull()

    screen = MENU_SCREEN
    act(() => {
      vi.advanceTimersByTime(450)
    })
    expect(result.current.menu?.options.map((option) => option.key)).toEqual(['1', '2', '3'])

    rerender({ active: false })
    expect(result.current.menu).toBeNull()
  })

  it('writes the feedback row, then the text, then Enter, each on its own', () => {
    const write = vi.fn()
    const { result } = renderHook(() => useNativeChatPlanMenu(true, () => MENU_SCREEN))
    act(() => result.current.sendFeedback('3', 'Also add\ntests  please', write))
    expect(write.mock.calls).toEqual([['3']])

    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(write.mock.calls).toEqual([['3'], ['Also add tests please']])

    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(write.mock.calls).toEqual([['3'], ['Also add tests please'], ['\r']])
  })

  it('sends nothing for blank feedback', () => {
    const write = vi.fn()
    const { result } = renderHook(() => useNativeChatPlanMenu(true, () => MENU_SCREEN))
    act(() => result.current.sendFeedback('3', '   ', write))
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(write).not.toHaveBeenCalled()
  })
})
