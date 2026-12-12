// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { ChatCardsSetting } from './ChatCardsSetting'

afterEach(cleanup)

describe('the chat cards in Settings', () => {
  it('turns a hidden card back on', () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({
      settings: { nativeChatTurnDiffSummary: false } as never,
      updateSettings: updateSettings as never,
      settingsSearchQuery: ''
    })
    render(<ChatCardsSetting />)
    const toggle = screen.getByRole('switch', { name: 'Chat file changes summary' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(updateSettings).toHaveBeenCalledWith({ nativeChatTurnDiffSummary: true })
  })

  it('the cards link to it: openSettingsTarget maps the chat pane to Appearance', () => {
    useAppStore
      .getState()
      .openSettingsTarget({ pane: 'chat', repoId: null, sectionId: 'chat-turn-diff-summary' })
    expect(useAppStore.getState().settingsNavigationTarget).toMatchObject({
      pane: 'appearance',
      sectionId: 'chat-turn-diff-summary'
    })
  })
})
