// @vitest-environment happy-dom

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Claude Code's TUI as far as a model switch goes, measured on 2.1.250, 2.1.325 and 2.1.346:
 * a typed `/model X` or `/effort X`, Enter in the picker or a row's digit saves the pick to the
 * account's settings.json; the picker's `s` switches this session only (ORCA-1719).
 */
class FakeClaude {
  readonly rows = ['Default (recommended)', 'Opus', 'Fable', 'Sonnet', 'Haiku']
  session = { model: 'Opus', effort: 'medium' }
  picker: { cursor: number; effort: number } | null = null
  line = ''
  private readonly efforts = ['Low', 'Medium', 'High', 'xHigh', 'Max']
  private readonly watchers = new Set<(data: string) => void>()

  constructor(
    readonly settingsPath: string,
    readonly hasSessionKey = true
  ) {}

  watch(watcher: (data: string) => void): () => void {
    this.watchers.add(watcher)
    return () => this.watchers.delete(watcher)
  }

  input(raw: string): void {
    if (this.picker) {
      this.pickerKey(raw)
      return
    }
    for (const char of raw) {
      if (char === '\r') {
        this.submit(this.line.trim())
        this.line = ''
      } else {
        this.line += char
      }
    }
  }

  screen(): string {
    const prompt = `❯ ${this.line}`
    if (!this.picker) {
      return `${prompt}\n`
    }
    const rows = this.rows.map((label, index) => {
      const mark = label === this.session.model ? ' ✔' : ''
      return `  ${index === this.picker?.cursor ? '❯' : ' '} ${index + 1}. ${label}${mark}   ${label} 5.5 · a model`
    })
    const hint = this.hasSessionKey
      ? '↑/↓ to navigate · s to use this session only · enter to save · esc to cancel'
      : 'Enter to confirm · Esc to exit'
    return [
      '❯ /model',
      '─'.repeat(40),
      '  Select model',
      '  Your pick is the default for new sessions.',
      ...rows,
      `  ◐ ${this.efforts[this.picker.effort]} effort ←/→ to adjust`,
      `  ${hint}`
    ].join('\n')
  }

  private submit(text: string): void {
    const [command, value] = text.split(/\s+/)
    if (command === '/model' && !value) {
      const current = this.rows.indexOf(this.session.model)
      this.picker = {
        cursor: Math.max(0, current),
        effort: this.efforts.findIndex((e) => e.toLowerCase() === this.session.effort)
      }
    } else if (command === '/model') {
      const label = this.rows.find((row) => row.toLowerCase() === value) ?? value
      this.save({ model: value })
      this.close(
        { ...this.session, model: label },
        `Set model to ${label} 5.5 and saved as your default`
      )
    } else if (command === '/effort') {
      this.save({ effortLevel: value })
      this.close(
        { ...this.session, effort: value },
        `Set effort level to ${value} (saved as your default)`
      )
    }
  }

  private pickerKey(raw: string): void {
    const picker = this.picker!
    const label = this.rows[picker.cursor]
    const effort = this.efforts[picker.effort].toLowerCase()
    if (raw === '\u001b[B' || raw === '\u001b[A') {
      const move = raw === '\u001b[B' ? 1 : -1
      picker.cursor = Math.min(this.rows.length - 1, Math.max(0, picker.cursor + move))
    } else if (raw === '\u001b[C' || raw === '\u001b[D') {
      const move = raw === '\u001b[C' ? 1 : -1
      picker.effort = Math.min(this.efforts.length - 1, Math.max(0, picker.effort + move))
    } else if (raw === 's' && this.hasSessionKey) {
      this.close({ model: label, effort }, `Set model to ${label} 5.5 for this session only`)
    } else if (raw === '\r' || /^[1-9]$/.test(raw)) {
      this.save({ model: label.toLowerCase(), effortLevel: effort })
      this.close({ model: label, effort }, `Set model to ${label} 5.5 and saved as your default`)
    } else if (raw === '\u001b') {
      this.close(this.session, `Kept model as ${this.session.model}`)
    }
  }

  private close(session: { model: string; effort: string }, echo: string): void {
    this.picker = null
    this.session = session
    for (const watcher of this.watchers) {
      watcher(`\r\n  ⎿  ${echo}\r\n`)
    }
  }

  private save(fields: Record<string, string>): void {
    const saved = JSON.parse(readFileSync(this.settingsPath, 'utf8')) as Record<string, string>
    writeFileSync(this.settingsPath, JSON.stringify({ ...saved, ...fields }))
  }
}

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
