import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeClaude } from '../../../src/shared/__tests__/fake-claude-model-tui'
import type { ClaudeModelSessionTarget } from '../../../src/shared/claude-model-session-switch'
import { TERMINAL_READ_SCREEN_RUNTIME_CAPABILITY } from '../../../src/shared/protocol-version'
import type { RpcClient } from '../transport/rpc-client'
import {
  mobileClaudeSessionSwitchError,
  switchMobileClaudeModelForSession
} from './mobile-claude-model-session-switch'
import {
  clearMobileSessionOptionRecordsForTests,
  useMobileNativeChatSessionOptions,
  type MobileNativeChatSessionOptionsController
} from './use-mobile-native-chat-session-options'

const ACCOUNT_SETTINGS = '{"model":"opus","effortLevel":"high","theme":"dark"}'

/** The phone's host as far as the picker goes: a status read, the pane's screen and its input. */
function hostFor(cli: FakeClaude, capabilities: string[]): RpcClient {
  const sendRequest = vi.fn(async (method: string, params?: unknown) => {
    const args = (params ?? {}) as { text?: string; enter?: boolean; screen?: boolean }
    if (method === 'status.get') {
      return { id: '1', ok: true, result: { capabilities } }
    }
    if (method === 'terminal.read') {
      // An older host strips `screen` and answers with the tail alone.
      const screen = args.screen && capabilities.length > 0 ? cli.screen().split('\n') : undefined
      return { id: '1', ok: true, result: { terminal: { tail: [], screen } } }
    }
    if (method === 'terminal.send') {
      cli.input(`${args.text ?? ''}${args.enter ? '\r' : ''}`)
      return { id: '1', ok: true, result: { send: { accepted: true } } }
    }
    throw new Error(`unexpected ${method}`)
  })
  return { sendRequest } as unknown as RpcClient
}

describe("the phone's Claude model switch (ORCA-1720)", () => {
  let dir: string
  let settingsPath: string
  let unmount: (() => void) | null = null
  let api: MobileNativeChatSessionOptionsController | null = null
  const errors: string[] = []

  function chatPicker(cli: FakeClaude, capabilities = [TERMINAL_READ_SCREEN_RUNTIME_CAPABILITY]) {
    const client = hostFor(cli, capabilities)
    // The chat's send seam types a command and presses Enter on the pane.
    const dispatchCommand = async (command: string) => {
      cli.input(`${command}\r`)
      return 'accepted' as const
    }
    const switchForSession = async (target: ClaudeModelSessionTarget) => {
      const outcome = await switchMobileClaudeModelForSession({
        client,
        terminal: 'term-1',
        typeCommand: dispatchCommand,
        target
      })
      if (outcome !== 'switched') {
        errors.push(mobileClaudeSessionSwitchError(outcome))
      }
      return outcome === 'switched'
    }
    function Probe(): null {
      api = useMobileNativeChatSessionOptions({
        agent: 'claude',
        scopeKey: 'host\0worktree\0tab',
        reportedModel: 'claude-opus-5',
        dispatchCommand,
        switchForSession
      })
      return null
    }
    act(() => {
      const renderer = create(createElement(Probe))
      unmount = () => renderer.unmount()
    })
  }

  const pick = async (id: string, value: string): Promise<boolean> => {
    let applied = false
    await act(async () => {
      applied = await api!.setOption(id, value)
    })
    return applied
  }

  beforeEach(() => {
    clearMobileSessionOptionRecordsForTests()
    errors.length = 0
    dir = mkdtempSync(join(tmpdir(), 'orca-1720-'))
    settingsPath = join(dir, 'settings.json')
    writeFileSync(settingsPath, ACCOUNT_SETTINGS)
  })
  afterEach(() => {
    act(() => unmount?.())
    unmount = null
    api = null
    rmSync(dir, { recursive: true, force: true })
  })

  it("moves this pane's model and effort and leaves the account's settings.json as it was", async () => {
    const cli = new FakeClaude(settingsPath)
    chatPicker(cli)

    expect(await pick('model', 'sonnet')).toBe(true)
    expect(await pick('effort', 'low')).toBe(true)

    expect(cli.session).toEqual({ model: 'Sonnet', effort: 'low' })
    expect(cli.picker).toBeNull()
    expect(readFileSync(settingsPath, 'utf8')).toBe(ACCOUNT_SETTINGS)
    expect(errors).toEqual([])
    expect(api!.snapshot[0]!.kind).toMatchObject({ currentValue: 'sonnet' })
  })

  it("shows a switch the picker took as confirmed, not 'Sent to the agent — not confirmed'", async () => {
    const cli = new FakeClaude(settingsPath)
    chatPicker(cli)

    await pick('model', 'sonnet')
    await pick('effort', 'low')

    const effort = api!.snapshot.find((descriptor) => descriptor.id === 'effort')
    expect(api!.snapshot[0]).toMatchObject({ valueSource: 'applied' })
    expect(effort).toMatchObject({ valueSource: 'applied' })
    expect(effort!.kind).toMatchObject({ currentValue: 'low' })
  })

  it("switches in the phone's narrow pane, where Claude wraps the key hint mid-phrase", async () => {
    const cli = new FakeClaude(settingsPath, true, 40)
    chatPicker(cli)

    expect(await pick('model', 'haiku')).toBe(true)

    expect(cli.session).toEqual({ model: 'Haiku', effort: 'medium' })
    expect(readFileSync(settingsPath, 'utf8')).toBe(ACCOUNT_SETTINGS)
    expect(errors).toEqual([])
  })

  it('on a Claude Code without the session-only key, closes the picker, saves nothing and says why', async () => {
    const cli = new FakeClaude(settingsPath, false)
    chatPicker(cli)

    expect(await pick('model', 'sonnet')).toBe(false)

    expect(cli.session).toEqual({ model: 'Opus', effort: 'medium' })
    expect(cli.picker).toBeNull()
    expect(readFileSync(settingsPath, 'utf8')).toBe(ACCOUNT_SETTINGS)
    expect(errors).toEqual([expect.stringMatching(/Update Claude Code/)])
  })

  it('on a host that cannot read the screen, types nothing and asks to update Orca there', async () => {
    const cli = new FakeClaude(settingsPath)
    chatPicker(cli, [])

    expect(await pick('effort', 'low')).toBe(false)

    expect(cli.session).toEqual({ model: 'Opus', effort: 'medium' })
    expect(cli.picker).toBeNull()
    expect(cli.line).toBe('')
    expect(readFileSync(settingsPath, 'utf8')).toBe(ACCOUNT_SETTINGS)
    expect(errors).toEqual([expect.stringMatching(/Update Orca/)])
  })
})
