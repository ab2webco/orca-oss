// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import overlays from './__fixtures__/claude-2.1.345-overlays.json'
import {
  ARROW_DOWN,
  ARROW_UP,
  ENTER,
  ESC,
  screenTextFromSerialized
} from '../../../../shared/native-chat-tui-panel'

const storeState = { agentStatusByPaneKey: agentStatusesFrom({}) as ReadonlyMap<string, unknown> }
vi.mock('../../store', () => ({
  useAppStore: (selector: (state: typeof storeState) => unknown) => selector(storeState)
}))

import { NativeChatInteractiveCard } from './NativeChatInteractiveCard'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

const SERVER_NAMES = ['tracker', 'easel', 'claude-artifacts', 'computer-use']

/** Claude Code's /mcp overlay as it answers keys, drawn from the 2.1.345 captures. */
function fakeMcpTui() {
  const state = { view: 'servers' as 'servers' | 'server' | null, selected: 0 }
  const serversText = screenTextFromSerialized(overlays.mcpServers)
  const serverText = screenTextFromSerialized(overlays.mcpServer)
  const keys: string[] = []
  return {
    keys,
    state,
    read: (): string | null => {
      if (state.view === 'server') {
        return serverText
      }
      if (state.view !== 'servers') {
        return screenTextFromSerialized(overlays.idle)
      }
      return serversText
        .split('\n')
        .map((line) => {
          const name = SERVER_NAMES.find((candidate) =>
            new RegExp(`[✔◯] ${candidate}\\b`).test(line)
          )
          if (name === undefined) {
            return line
          }
          const body = line.replace(/^\s*(?:❯\s*)?/, '')
          return SERVER_NAMES.indexOf(name) === state.selected ? `  ❯ ${body}` : `    ${body}`
        })
        .join('\n')
    },
    send: (raw: string): void => {
      keys.push(raw)
      if (raw === ARROW_DOWN) {
        state.selected = Math.min(state.selected + 1, SERVER_NAMES.length - 1)
      } else if (raw === ARROW_UP) {
        state.selected = Math.max(state.selected - 1, 0)
      } else if (raw === ENTER && state.view === 'servers') {
        state.view = 'server'
      } else if (raw === ESC) {
        state.view = state.view === 'server' ? 'servers' : null
      }
    }
  }
}

function renderWith(
  tui: { read: () => string | null; send: (raw: string) => void },
  options: { canSend?: boolean; onShowing?: (showing: boolean) => void } = {}
) {
  return render(
    <NativeChatInteractiveCard
      paneKey="tab-1:leaf-1"
      canSend={options.canSend ?? true}
      transcriptSettled
      onShowingQuestionChange={options.onShowing}
      readTerminalScreen={tui.read}
      send={{ sendAnswer: vi.fn(), sendRaw: tui.send, cancelPending: vi.fn(), cancel: vi.fn() }}
    />
  )
}

afterEach(() => {
  cleanup()
})

describe('NativeChatTuiPanelCard in the chat (ORCA-1687, S2)', () => {
  it('shows the open /mcp overlay as a panel in place of the composer', async () => {
    const onShowing = vi.fn()
    renderWith(fakeMcpTui(), { onShowing })
    expect(await screen.findByText('MCP servers')).toBeInTheDocument()
    expect(screen.getByText('4 servers')).toBeInTheDocument()
    expect(screen.getByText('User MCPs')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /easel/ })).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: 'Connected' })).toHaveLength(3)
    expect(screen.getByRole('img', { name: 'Disabled' })).toBeInTheDocument()
    expect(onShowing).toHaveBeenLastCalledWith(true)
  })

  it('opens a server by moving the TUI selection to it, then Enter', async () => {
    const tui = fakeMcpTui()
    renderWith(tui)
    fireEvent.click(await screen.findByRole('button', { name: /easel/ }))
    await waitFor(() => expect(screen.getByText('Capabilities')).toBeInTheDocument(), {
      timeout: 3000
    })
    expect(tui.keys).toEqual([ARROW_DOWN, ENTER])
    expect(screen.getByText('uvx tracker-mcp@latest')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View tools' })).toBeInTheDocument()
    // The header's Back stands for the view's own "Back" row.
    expect(screen.queryByRole('button', { name: /^Back$/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Back$/ })).toHaveLength(1)
  })

  it('closes with Esc until the overlay is gone, and gives the composer back', async () => {
    const tui = fakeMcpTui()
    tui.state.view = 'server'
    const onShowing = vi.fn()
    renderWith(tui, { onShowing })
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByTestId('native-chat-tui-panel')).toBeNull(), {
      timeout: 3000
    })
    expect(tui.keys).toEqual([ESC, ESC])
    expect(onShowing).toHaveBeenLastCalledWith(false)
  })

  // ORCA-1748: the report ran a task after the panel left, so a frame could show neither panel nor composer.
  it('gives the composer back in the same commit the panel leaves', async () => {
    const tui = fakeMcpTui()
    function ChatWithComposer(): React.JSX.Element {
      const [replaced, setReplaced] = useState(false)
      return (
        <>
          <NativeChatInteractiveCard
            paneKey="tab-1:leaf-1"
            canSend
            transcriptSettled
            onShowingQuestionChange={setReplaced}
            readTerminalScreen={tui.read}
            send={{
              sendAnswer: vi.fn(),
              sendRaw: tui.send,
              cancelPending: vi.fn(),
              cancel: vi.fn()
            }}
          />
          {replaced ? null : <textarea data-testid="composer" />}
        </>
      )
    }
    render(<ChatWithComposer />)
    await screen.findByTestId('native-chat-tui-panel')
    let blankStates = 0
    const observer = new MutationObserver(() => {
      if (!screen.queryByTestId('native-chat-tui-panel') && !screen.queryByTestId('composer')) {
        blankStates += 1
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.getByTestId('composer')).toBeInTheDocument(), {
      timeout: 3000
    })
    observer.disconnect()
    expect(screen.queryByTestId('native-chat-tui-panel')).toBeNull()
    expect(blankStates).toBe(0)
  })

  it('types the /resume search into the TUI', async () => {
    const keys: string[] = []
    renderWith({ read: () => overlays.resumeList, send: (raw) => keys.push(raw) })
    const input = await screen.findByPlaceholderText('Search sessions')
    fireEvent.change(input, { target: { value: 're' } })
    fireEvent.change(input, { target: { value: 'r' } })
    expect(keys).toEqual(['re', '\u007f'])
  })

  it('shows the rows the TUI scrolled out of view: down to the last row, then down past it', async () => {
    const keys: string[] = []
    let selected = 0
    const tools = ['alpha', 'beta', 'gamma', 'delta']
    const read = (): string =>
      [
        '\u2594'.repeat(60),
        '  Tools for tracker',
        '  6 tools',
        ...tools.map((tool, index) => `  ${index === selected ? '❯ ' : '  '}${tool}`),
        '    ↓ 2 more',
        '  ↑/↓ to navigate · enter to view · esc to go back'
      ].join('\r\n')
    renderWith({
      read,
      send: (raw) => {
        keys.push(raw)
        selected = Math.min(selected + 1, tools.length - 1)
      }
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Show 2 more' }))
    await waitFor(() => expect(keys).toHaveLength(5), { timeout: 3000 })
    expect(new Set(keys)).toEqual(new Set([ARROW_DOWN]))
  })

  // ORCA-1687 S3b: a fresh folder's trust question waited behind the chat with no way to answer it.
  it("shows the folder trust dialog as a card and answers it with the TUI's own keys", async () => {
    const keys: string[] = []
    let selected = 0
    const choices = ['No, exit', 'Yes, I trust this folder']
    const read = (): string =>
      [
        '─'.repeat(60),
        ' Accessing workspace:',
        '',
        ' /home/user/demo',
        '',
        ' Quick safety check: Is this a project you created or one you trust?',
        '',
        ...choices.map((choice, index) => (index === selected ? ` ❯ ${choice}` : `   ${choice}`)),
        '',
        ' enter to confirm · esc to cancel'
      ].join('\r\n')
    const onShowing = vi.fn()
    renderWith(
      {
        read,
        send: (raw) => {
          keys.push(raw)
          selected = raw === ARROW_DOWN ? 1 : raw === ARROW_UP ? 0 : selected
        }
      },
      { onShowing }
    )
    expect(await screen.findByTestId('native-chat-tui-dialog')).toBeInTheDocument()
    expect(screen.getByText('/home/user/demo')).toBeInTheDocument()
    expect(onShowing).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: 'Yes, I trust this folder' }))
    await waitFor(() => expect(keys).toEqual([ARROW_DOWN, ENTER]), { timeout: 3000 })
  })

  it('shows nothing while another device holds the pane', async () => {
    renderWith(fakeMcpTui(), { canSend: false })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByTestId('native-chat-tui-panel')).toBeNull()
  })
})
