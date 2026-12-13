// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import codexScreens from './__fixtures__/codex-0.177.4-hooks-review.json'
import type { NativeChatInteractiveSend } from './use-native-chat-interactive-send'

vi.mock('../../store', () => ({
  useAppStore: (selector: (state: { agentStatusByPaneKey: object }) => unknown) =>
    selector({ agentStatusByPaneKey: {} })
}))

import { NativeChatInteractiveCard } from './NativeChatInteractiveCard'
import { ARROW_DOWN } from './native-chat-tui-panel'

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
  afterEach(() => {
    cleanup()
    sendRaw.mockClear()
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
})
