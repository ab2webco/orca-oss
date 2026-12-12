// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeChatPermissionModePill } from './NativeChatPermissionModePill'
import type { NativeChatPermissionMode } from './native-chat-permission-mode'

afterEach(() => {
  cleanup()
})

function renderPill(mode: NativeChatPermissionMode): HTMLElement {
  render(
    <NativeChatPermissionModePill
      control={{ mode, switching: false, select: () => {} } as never}
      isWorking={false}
    />
  )
  return screen.getByRole('button')
}

describe('NativeChatPermissionModePill', () => {
  it('keeps the bypass label neutral and marks only its icon', () => {
    const pill = renderPill('bypass')
    expect(pill).toHaveTextContent('Skip permissions')
    expect(pill.className).not.toContain('text-destructive')
    expect(pill.querySelector('[data-native-chat-permission-mode-icon="bypass"]')).toHaveClass(
      'text-destructive'
    )
  })

  it('draws every other mode in neutral tones with its own icon', () => {
    for (const mode of ['ask', 'acceptEdits', 'plan', 'auto'] as const) {
      const pill = renderPill(mode)
      const icon = pill.querySelector(`[data-native-chat-permission-mode-icon="${mode}"]`)
      expect(icon).not.toBeNull()
      expect(icon).not.toHaveClass('text-destructive')
      cleanup()
    }
  })
})

describe('NativeChatPermissionModePill menu', () => {
  it('shows the current bypass row as selected, not disabled, and picking it changes nothing', async () => {
    const select = vi.fn()
    render(
      <NativeChatPermissionModePill
        control={{ mode: 'bypass', switching: false, select } as never}
        isWorking={false}
      />
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button'))
    const row = await screen.findByRole('menuitemradio', { name: /Skip permissions/ })
    expect(row).toHaveAttribute('aria-checked', 'true')
    expect(row).not.toHaveAttribute('data-disabled')
    await user.click(row)
    expect(select).not.toHaveBeenCalled()
  })
})
