// @vitest-environment happy-dom

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeClaude } from '../../../../shared/__tests__/fake-claude-model-tui'

let cli: FakeClaude

vi.mock('./native-chat-runtime-send', () => ({
  sendNativeChatMessageVerified: async (_settings: unknown, _ptyId: string, text: string) => {
    cli.input(`${text}\r`)
    return true
  },
  typeNativeChatCommand: vi.fn()
}))
vi.mock('@/runtime/runtime-terminal-inspection', () => ({
  isRemoteRuntimePtyId: () => false,
  sendRuntimePtyInput: (_settings: unknown, _ptyId: string, raw: string) => {
    cli.input(raw)
    return true
  }
}))
vi.mock('../terminal-pane/pty-data-sidecar-subscriptions', () => ({
  subscribeToPtyData: (_ptyId: string, watcher: (data: string) => void) => cli.watch(watcher)
}))
vi.mock('@/runtime/runtime-terminal-stream', () => ({ subscribeToRuntimeTerminalData: vi.fn() }))
vi.mock('./native-chat-pty-send-queue', () => ({
  cancelNativeChatPtySends: vi.fn(),
  waitForNativeChatPtyIdle: vi.fn()
}))
vi.mock('@/lib/native-chat-telemetry', () => ({ emitNativeChatMessageSent: vi.fn() }))

import { useNativeChatSessionOptionCommand } from './use-native-chat-session-option-command'
import { createNativeChatPtySessionOptions } from './native-chat-pty-session-options'
import {
  clearNativeChatSessionOptionCacheForTests,
  seedNativeChatAppliedSessionOptions
} from './native-chat-session-option-cache'

const ACCOUNT_SETTINGS = '{"model":"opus","effortLevel":"high","theme":"dark"}'

function chatPicker() {
  const hook = renderHook(() =>
    useNativeChatSessionOptionCommand({
      agent: 'claude',
      disabled: false,
      resolveTarget: () => ({ settings: {}, ptyId: 'pty-1' }),
      setHistory: vi.fn(),
      readTerminalScreen: () => cli.screen()
    })
  )
  seedNativeChatAppliedSessionOptions('pty-1', 'claude', { model: 'opus', effort: 'medium' })
  return createNativeChatPtySessionOptions({
    agent: 'claude',
    scopeKey: 'pty-1',
    mode: 'live',
    dispatchCommand: hook.result.current.dispatch
  })!
}

describe("the chat picker's Claude model switch (ORCA-1719)", () => {
  let dir: string

  beforeEach(() => {
    clearNativeChatSessionOptionCacheForTests()
    dir = mkdtempSync(join(tmpdir(), 'orca-1719-'))
    writeFileSync(join(dir, 'settings.json'), ACCOUNT_SETTINGS)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it("moves this pane's model and effort and leaves the account's settings.json as it was", async () => {
    cli = new FakeClaude(join(dir, 'settings.json'))
    const surface = chatPicker()

    await surface.setOption('model', 'sonnet')
    await surface.setOption('effort', 'low')

    expect(cli.session).toEqual({ model: 'Sonnet', effort: 'low' })
    expect(cli.picker).toBeNull()
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe(ACCOUNT_SETTINGS)
  })

  it("an effort change keeps the pane's own model even when Orca's record of it is stale", async () => {
    cli = new FakeClaude(join(dir, 'settings.json'))
    // Orca's record still says Opus (seeded below); the pane already runs Sonnet.
    cli.session = { model: 'Sonnet', effort: 'medium' }
    const surface = chatPicker()

    await surface.setOption('effort', 'low')

    expect(cli.session).toEqual({ model: 'Sonnet', effort: 'low' })
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe(ACCOUNT_SETTINGS)
  })

  it('on a Claude Code without the session-only key, closes the picker and saves nothing', async () => {
    cli = new FakeClaude(join(dir, 'settings.json'), false)
    const surface = chatPicker()

    await expect(surface.setOption('model', 'sonnet')).rejects.toThrow(/Update Claude Code/)

    expect(cli.session).toEqual({ model: 'Opus', effort: 'medium' })
    expect(cli.picker).toBeNull()
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe(ACCOUNT_SETTINGS)
  })
})
