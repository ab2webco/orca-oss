// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makePaneKey } from '../../../../../../shared/stable-pane-id'
import { askUntilOnSharedServer, CodexSharedServerBanner } from './CodexSharedServerBanner'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const PTY = 'worktree-1@@pty-1'
const TAB = 'tab-1'
const LEAF = '6f1c2b8e-4d3a-4b5c-9e7f-0a1b2c3d4e5f'
const TITLE = 'This Codex is sharing a server with your other Codex tabs'

let container: HTMLDivElement
let root: Root
let isCodexOnSharedServer: ReturnType<typeof vi.fn>
let disableCodexSharedServerAutoStart: ReturnType<typeof vi.fn>
let updateSettings: ReturnType<typeof vi.fn>

function seedStore(settings: Record<string, unknown>, agent: string | null = 'codex'): void {
  useAppStore.setState({
    settings: settings as never,
    paneForegroundAgentByPaneKey: agent
      ? ({ [makePaneKey(TAB, LEAF)]: { agent, shellForeground: false } } as never)
      : {},
    updateSettings: updateSettings as never
  })
}

async function renderBanner(): Promise<void> {
  await act(async () => {
    root.render(<CodexSharedServerBanner ptyId={PTY} tabId={TAB} leafId={LEAF} />)
  })
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function button(label: string): HTMLButtonElement {
  const match = Array.from(document.body.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label
  )
  if (!match) {
    throw new Error(`missing ${label} button`)
  }
  return match
}

beforeEach(() => {
  vi.useFakeTimers()
  useAppStore.setState(useAppStore.getInitialState(), true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  isCodexOnSharedServer = vi.fn(async () => ({ joined: true, openedBeforeWrapper: false }))
  disableCodexSharedServerAutoStart = vi.fn(async () => true)
  updateSettings = vi.fn(async () => {})
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      pty: {
        isCodexOnSharedServer,
        disableCodexSharedServerAutoStart,
        stopCodexSharedServer: vi.fn(async () => true)
      },
      ui: { writeClipboardText: vi.fn(async () => {}) }
    }
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('askUntilOnSharedServer', () => {
  it('asks at 1, 4 and 10 seconds and stops at the first yes', async () => {
    const ask = vi
      .fn()
      .mockResolvedValueOnce({ joined: false })
      .mockResolvedValueOnce({ joined: true, openedBeforeWrapper: false })
    const onJoined = vi.fn()
    askUntilOnSharedServer(ask, PTY, onJoined)
    await vi.advanceTimersByTimeAsync(999)
    expect(ask).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(onJoined).toHaveBeenCalledWith({ joined: true, openedBeforeWrapper: false })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('drops an answer that arrives after cancel', async () => {
    const onJoined = vi.fn()
    const cancel = askUntilOnSharedServer(
      async () => ({ joined: true, openedBeforeWrapper: false }),
      PTY,
      onJoined
    )
    cancel()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(onJoined).not.toHaveBeenCalled()
  })
})

describe('CodexSharedServerBanner', () => {
  it('warns on a Codex pane whose process joined the shared server', async () => {
    seedStore({})
    await renderBanner()
    expect(container.textContent).not.toContain(TITLE)
    await advance(1_000)
    expect(isCodexOnSharedServer).toHaveBeenCalledWith(PTY)
    expect(container.textContent).toContain(TITLE)
  })

  it('never asks while the warning or isolation is off, or the pane runs no Codex', async () => {
    for (const [settings, agent] of [
      [{ codexSharedServerWarning: false }, 'codex'],
      [{ codexTerminalServerIsolation: false }, 'codex'],
      [{}, 'claude']
    ] as const) {
      seedStore(settings, agent)
      await renderBanner()
      await advance(20_000)
    }
    expect(isCodexOnSharedServer).not.toHaveBeenCalled()
    expect(container.textContent).not.toContain(TITLE)
  })

  it("turns the warning off from Don't show again", async () => {
    seedStore({})
    await renderBanner()
    await advance(1_000)
    const dontShow = Array.from(container.querySelectorAll('button')).find((candidate) =>
      /show again/i.test(candidate.textContent ?? '')
    )
    expect(dontShow).toBeDefined()
    await act(async () => dontShow!.click())
    expect(updateSettings).toHaveBeenCalledWith({ codexSharedServerWarning: false })
  })

  it('runs the fix against this pane from the Fix dialog', async () => {
    seedStore({})
    await renderBanner()
    await advance(1_000)
    await act(async () => button('Fix').click())
    expect(document.body.textContent).toContain('Give each Codex tab its own server?')
    await act(async () => button('Turn off sharing').click())
    expect(disableCodexSharedServerAutoStart).toHaveBeenCalledWith(PTY)
  })
})
