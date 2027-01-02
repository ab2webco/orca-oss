import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeTerminalSwitchCapture } from '../claude-accounts/atomic-terminal-account-switch'
import {
  awaitClaudeTerminalSourceForeground,
  type ClaudeTerminalForegroundRuntime
} from './claude-terminal-foreground-control'

const capture = { terminal: 'term_pane' } as ClaudeTerminalSwitchCapture

function runtimeShowing(foregroundProcess: string): ClaudeTerminalForegroundRuntime {
  return {
    inspectTerminalProcess: async () => ({ foregroundProcess, hasChildProcesses: true }),
    sendTerminal: async () => {
      throw new Error('the wait must never type into the pane')
    }
  } as unknown as ClaudeTerminalForegroundRuntime
}

async function settle(promise: Promise<boolean>): Promise<boolean> {
  let outcome: boolean | undefined
  void promise.then((value) => {
    outcome = value
  })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(outcome).toBeDefined()
  return outcome!
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('awaitClaudeTerminalSourceForeground', () => {
  it('sees a plain Claude pane own its foreground', async () => {
    await expect(
      settle(awaitClaudeTerminalSourceForeground(runtimeShowing('claude'), capture))
    ).resolves.toBe(true)
  })

  // A lead runs under `orca claude-teams`, which execs the Orca binary as Node and
  // keeps that process in front of the Claude it starts (ORCA-1838).
  it.each(['Orca', 'orca', 'orca-dev', 'orca-ide'])(
    'sees a lead pane whose foreground is the Agent Teams wrapper %s',
    async (wrapper) => {
      await expect(
        settle(awaitClaudeTerminalSourceForeground(runtimeShowing(wrapper), capture))
      ).resolves.toBe(true)
    }
  )

  it('sees a native Claude the kernel names by its version', async () => {
    await expect(
      settle(awaitClaudeTerminalSourceForeground(runtimeShowing('2.1.220'), capture))
    ).resolves.toBe(true)
  })

  // Linux reads the foreground from /proc/<pgrp>/cmdline, so it arrives as argv[0].
  it.each([
    '/Applications/Orca.app/Contents/MacOS/Orca',
    '/opt/orca/orca',
    '/home/dev/.local/share/claude/versions/2.1.220',
    '/home/dev/.local/bin/claude'
  ])('sees a lead pane whose foreground is reported as the full path %s', async (path) => {
    await expect(
      settle(awaitClaudeTerminalSourceForeground(runtimeShowing(path), capture))
    ).resolves.toBe(true)
  })

  it('gives up when the pane only ever shows its shell', async () => {
    await expect(
      settle(awaitClaudeTerminalSourceForeground(runtimeShowing('zsh'), capture))
    ).resolves.toBe(false)
  })
})
