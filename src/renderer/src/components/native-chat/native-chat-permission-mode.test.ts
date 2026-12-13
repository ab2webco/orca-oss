import { describe, expect, it, vi } from 'vitest'
import {
  readPermissionModeFromScreen,
  switchNativeChatPermissionMode,
  type NativeChatPermissionMode
} from './native-chat-permission-mode'

// Footer rows as Claude Code 2.1.345 draws them (measured in a pty), including the serializer's lost spaces.
const FOOTER = {
  ask: '⏸ manual mode on · ← for agents',
  acceptEdits: '⏵⏵ accept edits on(shift+tab to cycle) · ← for agents',
  plan: '⏸ plan mode on (shift+tab o cycle) · ←foragents',
  auto: '⏵⏵ auto mode on (shift+tab to cycle) · ← for agents',
  bypass: '⏵⏵ bypass permissions on (shift+tab to cycle)'
} as const

function screen(footer: string, extra: string[] = []): string {
  return ['❯ ', '────────────', ...extra, footer, 'repo · Sonnet 5.5 · 5h 15%'].join('\n')
}

describe('readPermissionModeFromScreen', () => {
  it.each(Object.entries(FOOTER))('reads the %s footer', (mode, footer) => {
    expect(readPermissionModeFromScreen(screen(footer))).toBe(mode)
  })

  it('reads the footer through ANSI colour codes', () => {
    expect(
      readPermissionModeFromScreen(screen('\u001b[38;5;214m⏵⏵ auto mode on\u001b[0m (shift+tab)'))
    ).toBe('auto')
  })

  it('ignores the same words in a message or in the input box', () => {
    expect(
      readPermissionModeFromScreen(
        screen(FOOTER.ask, ['❯ turn plan mode on please', 'Claude: auto mode on is available'])
      )
    ).toBe('ask')
  })

  it('reads nothing while the footer is hidden by a dialog', () => {
    expect(readPermissionModeFromScreen('Do you trust this folder?\n❯ 1. Yes')).toBeNull()
    expect(readPermissionModeFromScreen(null)).toBeNull()
  })
})

// The TUI cycles on Shift+Tab; bypass joins the cycle only when the session started with it.
function cyclingScreen(order: NativeChatPermissionMode[], start: NativeChatPermissionMode) {
  let index = order.indexOf(start)
  return {
    read: () => screen(FOOTER[order[index]]),
    press: vi.fn(() => {
      index = (index + 1) % order.length
    })
  }
}

describe('switchNativeChatPermissionMode', () => {
  const settle = () => Promise.resolve()

  it('presses Shift+Tab until the footer shows the target', async () => {
    const tui = cyclingScreen(['auto', 'ask', 'acceptEdits', 'plan'], 'auto')
    const result = await switchNativeChatPermissionMode({
      target: 'acceptEdits',
      read: tui.read,
      press: tui.press,
      settle
    })
    expect(result).toBe('done')
    expect(tui.press).toHaveBeenCalledTimes(2)
  })

  it('presses nothing when the footer already shows the target', async () => {
    const tui = cyclingScreen(['auto', 'ask'], 'ask')
    expect(
      await switchNativeChatPermissionMode({
        target: 'ask',
        read: tui.read,
        press: tui.press,
        settle
      })
    ).toBe('done')
    expect(tui.press).not.toHaveBeenCalled()
  })

  it('reports a mode the session cannot enter after one full cycle, back where it started', async () => {
    const tui = cyclingScreen(['auto', 'ask', 'acceptEdits', 'plan'], 'ask')
    const result = await switchNativeChatPermissionMode({
      target: 'bypass',
      read: tui.read,
      press: tui.press,
      settle
    })
    expect(result).toBe('unavailable')
    expect(tui.press).toHaveBeenCalledTimes(4)
    expect(readPermissionModeFromScreen(tui.read())).toBe('ask')
  })

  it('stops when the footer cannot be read', async () => {
    const press = vi.fn()
    expect(
      await switchNativeChatPermissionMode({
        target: 'plan',
        read: () => 'Do you trust this folder?',
        press,
        settle
      })
    ).toBe('unreadable')
    expect(press).not.toHaveBeenCalled()
  })
})
