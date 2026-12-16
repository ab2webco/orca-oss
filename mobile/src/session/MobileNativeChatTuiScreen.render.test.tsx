import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import screens from '../../../src/renderer/src/components/terminal-chat/__fixtures__/claude-2.1.348-first-run-and-menus.json'
import { FakeClaude } from '../../../src/shared/__tests__/fake-claude-model-tui'
import { screenTextFromSerialized } from '../../../src/shared/native-chat-tui-panel'
import { TUI_MENU_HOLD_MS } from '../../../src/shared/native-chat-tui-panel-keys'
import type { RpcClient } from '../transport/rpc-client'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

import { MobileNativeChatTuiCard } from './MobileNativeChatTuiCard'
import {
  MOBILE_TUI_SCREEN_POLL_MS,
  useMobileNativeChatTuiScreen
} from './use-mobile-native-chat-tui-screen'

const ARROW_DOWN = '\u001b[B'
const ESC = '\u001b'

/** The pane's screen as its host's `terminal.read {screen: true}` returns it: plain lines. */
const hostLines = (serialized: string): string[] => screenTextFromSerialized(serialized).split('\n')

type Host = {
  client: RpcClient
  reads: unknown[]
  keys: string[]
  /** What the pane shows now; a function, so a key can change it. */
  screen: () => string[] | null
}

function fakeHost(screen: () => string[] | null, onKey?: (key: string) => void): Host {
  const host: Host = { client: null as unknown as RpcClient, reads: [], keys: [], screen }
  const sendRequest = vi.fn(async (method: string, params?: unknown) => {
    const args = (params ?? {}) as { text?: string; enter?: boolean }
    if (method === 'terminal.read') {
      host.reads.push(params)
      const lines = host.screen()
      return lines
        ? { id: '1', ok: true, result: { terminal: { tail: [], screen: lines } } }
        : { id: '1', ok: false, error: { code: 'unavailable', message: 'gone' } }
    }
    if (method === 'terminal.send') {
      const key = `${args.text ?? ''}${args.enter ? '\r' : ''}`
      host.keys.push(key)
      onKey?.(key)
      return { id: '1', ok: true, result: { send: { accepted: true } } }
    }
    throw new Error(`unexpected ${method}`)
  })
  host.client = { sendRequest } as unknown as RpcClient
  return host
}

function Harness(props: {
  host: Host
  paused?: boolean
  onOpenTerminal?: () => void
  onUnreachable?: (message: string) => void
}): React.JSX.Element | null {
  const deviceTokenRef = useRef<string | null>('device-1')
  const pausedRef = useRef(props.paused ?? false)
  const control = useMobileNativeChatTuiScreen({
    client: props.host.client,
    watching: true,
    working: false,
    canSend: true,
    terminal: 'term-1',
    deviceTokenRef,
    pausedRef,
    onOpenTerminal: props.onOpenTerminal ?? (() => {}),
    onUnreachable: props.onUnreachable ?? (() => {})
  })
  return control ? createElement(MobileNativeChatTuiCard, { control }) : null
}

describe('the phone shows what Claude waits on in the pane as a card (ORCA-1708)', () => {
  let container: HTMLDivElement
  let root: Root
  let settingsDir: string

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    settingsDir = mkdtempSync(join(tmpdir(), 'orca-1708-phone-'))
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    rmSync(settingsDir, { recursive: true, force: true })
    vi.useRealTimers()
  })

  const advance = async (ms: number): Promise<void> => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }
  const card = (): HTMLElement | null =>
    container.querySelector('[data-testid="mobile-native-chat-tui-screen"]')
  const pressText = async (text: string): Promise<void> => {
    const target = [...container.querySelectorAll<HTMLElement>('*')].find(
      (element) => element.textContent === text && element.children.length === 0
    )
    expect(target, `no element reads "${text}"`).toBeTruthy()
    await act(async () => {
      target!.click()
    })
  }

  it("shows Claude's first-run theme picker with its choices, reading only the screen", async () => {
    const host = fakeHost(() => hostLines(screens.onboardingTheme))
    act(() => root.render(createElement(Harness, { host })))
    await advance(0)

    expect(card()?.textContent).toContain(
      'Choose the text style that looks best with your terminal'
    )
    expect(card()?.textContent).toContain('Dark mode (colorblind-friendly)')
    // Why the cursor: past the last line it returns no tail, so each poll ships the screen alone.
    expect(host.reads[0]).toEqual({
      terminal: 'term-1',
      screen: true,
      cursor: Number.MAX_SAFE_INTEGER
    })
  })

  it('shows the sign-in link and sends the pasted code, then Enter on its own', async () => {
    const host = fakeHost(() => hostLines(screens.onboardingLoginUrl))
    act(() => root.render(createElement(Harness, { host })))
    await advance(0)

    expect(card()?.textContent).toContain('Open the sign-in page')
    const input = container.querySelector<HTMLInputElement>('input')
    expect(input).toBeTruthy()
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setValue?.call(input, 'abc-123')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await pressText('Sign in')
    await advance(5_000)
    expect(host.keys.slice(0, 2)).toEqual(['abc-123', '\r'])
  })

  it('holds a menu until it stays up, then picks a row with the keys the TUI reads', async () => {
    const settings = join(settingsDir, 'settings.json')
    writeFileSync(settings, '{}')
    const cli = new FakeClaude(settings)
    cli.input('/model\r')
    const host = fakeHost(
      () => cli.screen().split('\n'),
      (key) => cli.input(key)
    )
    act(() => root.render(createElement(Harness, { host })))
    await advance(0)
    expect(card()).toBeNull()

    await advance(MOBILE_TUI_SCREEN_POLL_MS)
    expect(MOBILE_TUI_SCREEN_POLL_MS).toBeGreaterThanOrEqual(TUI_MENU_HOLD_MS)
    expect(card()?.textContent).toContain('Select model')
    expect(card()?.textContent).toContain('Claude is waiting on this menu.')

    await pressText('4. Sonnet')
    await advance(10_000)
    expect(host.keys).toEqual([ARROW_DOWN, ARROW_DOWN, '\r'])
    expect(cli.session.model).toBe('Sonnet')
    expect(card()).toBeNull()
  })

  it('closes a menu with Esc and opens the terminal on request', async () => {
    const settings = join(settingsDir, 'settings.json')
    writeFileSync(settings, '{}')
    const cli = new FakeClaude(settings)
    cli.input('/model\r')
    const onOpenTerminal = vi.fn()
    const host = fakeHost(
      () => cli.screen().split('\n'),
      (key) => cli.input(key)
    )
    act(() => root.render(createElement(Harness, { host, onOpenTerminal })))
    await advance(MOBILE_TUI_SCREEN_POLL_MS)

    await pressText('Open in terminal')
    expect(onOpenTerminal).toHaveBeenCalledOnce()
    const close = container.querySelector<HTMLElement>('[aria-label="Close"]')
    await act(async () => {
      close!.click()
    })
    await advance(5_000)
    expect(host.keys).toEqual([ESC])
    expect(card()).toBeNull()
  })

  it('keeps the card through a failed read, and shows none on an idle pane', async () => {
    let lines: string[] | null = hostLines(screens.onboardingTheme)
    const host = fakeHost(() => lines)
    act(() => root.render(createElement(Harness, { host })))
    await advance(0)
    expect(card()).not.toBeNull()

    lines = null
    await advance(MOBILE_TUI_SCREEN_POLL_MS)
    expect(card()).not.toBeNull()

    lines = hostLines(screens.idle)
    await advance(MOBILE_TUI_SCREEN_POLL_MS)
    expect(card()).toBeNull()
  })

  it("reads nothing while the phone's own model switch drives /model", async () => {
    const host = fakeHost(() => hostLines(screens.modelMenu))
    act(() => root.render(createElement(Harness, { host, paused: true })))
    await advance(MOBILE_TUI_SCREEN_POLL_MS * 3)
    expect(host.reads).toEqual([])
    expect(card()).toBeNull()
  })
})
