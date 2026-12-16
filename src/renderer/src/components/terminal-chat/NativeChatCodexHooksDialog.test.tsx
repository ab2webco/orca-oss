// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import es from '@/i18n/locales/es.json'
import codexScreens from './__fixtures__/codex-0.177.4-hooks-review.json'
import type { NativeChatInteractiveSend } from './use-native-chat-interactive-send'

vi.mock('../../store', () => ({
  useAppStore: (selector: (state: { agentStatusByPaneKey: Map<string, unknown> }) => unknown) =>
    selector({ agentStatusByPaneKey: new Map() })
}))

import { NativeChatInteractiveCard } from './NativeChatInteractiveCard'
import { ARROW_DOWN } from '../../../../shared/native-chat-tui-panel'
import { codexHooksDialogText } from './native-chat-codex-hooks-copy'

const esHooks = es.components['native-chat'].tuiDialog.codexHooks

const sendRaw = vi.fn<NativeChatInteractiveSend['sendRaw']>()

function renderCard(onSwitchToTerminal?: () => void): void {
  render(
    <NativeChatInteractiveCard
      paneKey="tab-1:leaf-1"
      canSend
      transcriptSettled
      readTerminalScreen={() => codexScreens.hooksReview}
      onSwitchToTerminal={onSwitchToTerminal}
      send={{ sendAnswer: vi.fn(), sendRaw, cancelPending: vi.fn(), cancel: vi.fn() }}
    />
  )
}

// Why (ORCA-1734): a Codex member on this dialog showed an empty chat, so no one could answer it.
describe('chat view card for Codex "Hooks need review"', () => {
  afterEach(async () => {
    cleanup()
    sendRaw.mockClear()
    await i18n.changeLanguage('en')
  })

  it("shows the dialog with Codex's choices, and sends the TUI's keys for one", () => {
    renderCard(vi.fn())

    expect(screen.getByText('Hooks need review')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Trust all and continue' })).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: "Continue without trusting (hooks won't run)" })
    )
    expect(sendRaw).toHaveBeenCalledWith(ARROW_DOWN)
  })

  it('opens the terminal for "Review hooks", whose table the chat cannot drive', () => {
    const onSwitchToTerminal = vi.fn()
    renderCard(onSwitchToTerminal)

    expect(screen.queryByRole('button', { name: 'Review hooks' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Review in terminal' }))
    expect(onSwitchToTerminal).toHaveBeenCalledOnce()
    expect(sendRaw).not.toHaveBeenCalled()
  })

  // Why: the card is Orca's UI; in Spanish it mixed 'Revisar en la terminal' with Codex's English.
  it("reads Codex's known lines in the UI language and still sends the TUI's keys", async () => {
    await act(async () => {
      await i18n.changeLanguage('es')
    })
    renderCard(vi.fn())

    expect(screen.getByText(esHooks.title)).toBeInTheDocument()
    expect(
      screen.getByText(esHooks.newOrChanged_other.replace('{{count}}', '2'))
    ).toBeInTheDocument()
    expect(screen.getByText(esHooks.outsideSandbox)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: esHooks.trustAll })).toBeInTheDocument()
    expect(screen.queryByText('Hooks need review')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: esHooks.continueWithoutTrust }))
    expect(sendRaw).toHaveBeenCalledWith(ARROW_DOWN)
  })

  it('counts one changed hook in the UI language, and keeps a line Orca does not recognize', async () => {
    await act(async () => {
      await i18n.changeLanguage('es')
    })
    expect(codexHooksDialogText('1 hook is new or changed.')).toBe(
      esHooks.newOrChanged_one.replace('{{count}}', '1')
    )
    expect(codexHooksDialogText('Hooks from project config')).toBe('Hooks from project config')
  })
})
