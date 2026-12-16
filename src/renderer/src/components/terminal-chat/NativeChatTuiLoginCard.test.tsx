// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import overlays from './__fixtures__/claude-2.1.345-overlays.json'
import { ENTER } from '../../../../shared/native-chat-tui-panel'

const storeState = { agentStatusByPaneKey: agentStatusesFrom({}) as ReadonlyMap<string, unknown> }
vi.mock('../../store', () => ({
  useAppStore: (selector: (state: typeof storeState) => unknown) => selector(storeState)
}))

import { NativeChatInteractiveCard } from './NativeChatInteractiveCard'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

function renderWith(read: () => string | null, keys: string[], onShowing = vi.fn()) {
  return render(
    <NativeChatInteractiveCard
      paneKey="tab-1:leaf-1"
      canSend
      transcriptSettled
      onShowingQuestionChange={onShowing}
      readTerminalScreen={read}
      send={{
        sendAnswer: vi.fn(),
        sendRaw: (raw) => keys.push(raw),
        cancelPending: vi.fn(),
        cancel: vi.fn()
      }}
    />
  )
}

afterEach(() => {
  cleanup()
})

// Why (ORCA-1687, S4): a signed-out pane answered each chat message with `Not logged in`, and
// the /login menu, link and code field it needed lived only in the hidden terminal.
describe('sign-in cards in the chat', () => {
  it('offers Sign in on a signed-out pane, keeps the composer, and runs /login as text then Enter', async () => {
    const keys: string[] = []
    const onShowing = vi.fn()
    renderWith(() => overlays.signedOut, keys, onShowing)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(keys).toEqual(['/login', ENTER]), { timeout: 3000 })
    expect(onShowing).not.toHaveBeenCalledWith(true)
  })

  it('opens the sign-in page on this computer and sends the pasted code then Enter', async () => {
    const openUrl = vi.fn(async () => {})
    Object.assign(window, { api: { shell: { openUrl } } })
    const keys: string[] = []
    const onShowing = vi.fn()
    renderWith(() => overlays.loginUrl, keys, onShowing)
    fireEvent.click(await screen.findByRole('button', { name: 'Open the sign-in page' }))
    expect(openUrl).toHaveBeenCalledWith(`https://claude.ai/oauth/authorize?${'x'.repeat(46)}`)
    expect(onShowing).toHaveBeenLastCalledWith(true)
    fireEvent.change(screen.getByPlaceholderText('Paste the code from the sign-in page'), {
      target: { value: ' abc123#state ' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(keys).toEqual(['abc123#state', ENTER]), { timeout: 3000 })
  })

  it('lists the login methods as choices', async () => {
    renderWith(() => overlays.loginMethods, [])
    expect(
      await screen.findByRole('button', { name: /Claude account with subscription/ })
    ).toBeInTheDocument()
    expect(screen.getByText('Bedrock, Microsoft Foundry, Google Vertex AI')).toBeInTheDocument()
  })
})
