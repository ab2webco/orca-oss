// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import screens from './__fixtures__/claude-2.1.348-first-run-and-menus.json'
import {
  ARROW_DOWN,
  ENTER,
  ESC,
  screenTextFromSerialized
} from '../../../../shared/native-chat-tui-panel'
import { TUI_MENU_HOLD_MS } from '../../../../shared/native-chat-tui-panel-keys'

const storeState = { agentStatusByPaneKey: agentStatusesFrom({}) as ReadonlyMap<string, unknown> }
vi.mock('../../store', () => ({
  useAppStore: (selector: (state: typeof storeState) => unknown) => selector(storeState)
}))

import { NativeChatInteractiveCard } from './NativeChatInteractiveCard'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

const THEMES = [
  'Auto (match terminal)',
  'Dark mode',
  'Light mode',
  'Dark mode (colorblind-friendly)',
  'Light mode (colorblind-friendly)',
  'Dark mode (ANSI colors only)',
  'Light mode (ANSI colors only)'
]

/** A pane whose screen is `text`; `onKey` answers each key the chat writes. */
function fakeTui(text: string, onKey: (raw: string, tui: { text: string }) => void = () => {}) {
  const tui = { text, keys: [] as string[] }
  return {
    tui,
    read: (): string => tui.text,
    send: (raw: string): void => {
      tui.keys.push(raw)
      onKey(raw, tui)
    }
  }
}

/** Claude Code's first-run theme picker, with `❯` on `selected` (the checked theme stays Auto). */
function themeScreen(selected: number): string {
  return screenTextFromSerialized(screens.onboardingTheme)
    .split('\n')
    .map((line) => {
      const index = THEMES.indexOf(line.trim().replace(/^❯\s*(✔\s*)?/, ''))
      if (index === -1) {
        return line
      }
      const check = index === 0 ? '✔ ' : '  '
      return index === selected ? ` ❯ ${check}${THEMES[index]}` : `     ${THEMES[index]}`
    })
    .join('\n')
}

function renderWith(
  pane: { read: () => string | null; send: (raw: string) => void },
  options: { onShowing?: (showing: boolean) => void; onSwitchToTerminal?: () => void } = {}
) {
  return render(
    <NativeChatInteractiveCard
      paneKey="tab-1:leaf-1"
      canSend
      transcriptSettled
      onShowingQuestionChange={options.onShowing}
      onSwitchToTerminal={options.onSwitchToTerminal}
      readTerminalScreen={pane.read}
      send={{ sendAnswer: vi.fn(), sendRaw: pane.send, cancelPending: vi.fn(), cancel: vi.fn() }}
    />
  )
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('NativeChatTuiMenuCard in the chat (ORCA-1708)', () => {
  it('shows a /model the person opened as a card in place of the composer', async () => {
    const onShowing = vi.fn()
    const onSwitchToTerminal = vi.fn()
    renderWith(fakeTui(screenTextFromSerialized(screens.modelMenu)), {
      onShowing,
      onSwitchToTerminal
    })
    await advance(TUI_MENU_HOLD_MS + 1_000)
    expect(screen.getByTestId('native-chat-tui-menu')).toBeInTheDocument()
    expect(screen.getByText('Select model')).toBeInTheDocument()
    expect(screen.getByText('Claude is waiting on this menu.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /2\. Opus/ })).toBeInTheDocument()
    expect(onShowing).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: 'Open in terminal' }))
    expect(onSwitchToTerminal).toHaveBeenCalledOnce()
  })

  it('does not flash the /model that the composer picker opens and closes itself', async () => {
    const onShowing = vi.fn()
    const pane = fakeTui(screenTextFromSerialized(screens.modelMenu))
    renderWith(pane, { onShowing })
    await advance(TUI_MENU_HOLD_MS - 500)
    pane.tui.text = screenTextFromSerialized(screens.idle)
    await advance(TUI_MENU_HOLD_MS * 2)
    expect(screen.queryByTestId('native-chat-tui-menu')).not.toBeInTheDocument()
    expect(onShowing).not.toHaveBeenCalledWith(true)
  })

  it('closes the menu with Esc and gives the composer back', async () => {
    const onShowing = vi.fn()
    const pane = fakeTui(screenTextFromSerialized(screens.rewindMenu), (raw, tui) => {
      if (raw === ESC) {
        tui.text = screenTextFromSerialized(screens.idle)
      }
    })
    renderWith(pane, { onShowing })
    await advance(TUI_MENU_HOLD_MS + 1_000)
    expect(screen.getByText('Nothing to rewind to yet.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await advance(2_000)
    expect(pane.tui.keys).toEqual([ESC])
    expect(screen.queryByTestId('native-chat-tui-menu')).not.toBeInTheDocument()
    expect(onShowing).toHaveBeenLastCalledWith(false)
  })

  it('answers the first-run theme picker from its card at once, with the keys Claude reads', async () => {
    let selected = 0
    const pane = fakeTui(themeScreen(0), (raw, tui) => {
      if (raw === ARROW_DOWN) {
        selected += 1
        tui.text = themeScreen(selected)
      } else if (raw === ENTER) {
        tui.text = screenTextFromSerialized(screens.onboardingLogin)
      }
    })
    renderWith(pane)
    await advance(1_000)
    expect(screen.getByTestId('native-chat-tui-dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Light mode' }))
    await advance(3_000)
    expect(pane.tui.keys).toEqual([ARROW_DOWN, ARROW_DOWN, ENTER])
    expect(screen.getByTestId('native-chat-tui-login')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Claude account with subscription/ })).toBeVisible()
  })

  it('shows the first-run sign-in link with its code field, and the API key question', async () => {
    const pane = fakeTui(screenTextFromSerialized(screens.onboardingLoginUrl))
    renderWith(pane)
    await advance(1_000)
    expect(screen.getByRole('button', { name: 'Open the sign-in page' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Paste the code from the sign-in page')).toBeInTheDocument()
    pane.tui.text = screenTextFromSerialized(screens.apiKeyDialog)
    await advance(1_000)
    expect(screen.getByText('Detected a custom API key in your environment')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'No (recommended)' })).toBeInTheDocument()
  })
})
