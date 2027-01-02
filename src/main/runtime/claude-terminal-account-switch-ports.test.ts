import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeTerminalSwitchCapture } from '../claude-accounts/atomic-terminal-account-switch'
import { runAtomicClaudeTerminalAccountSwitch } from '../claude-accounts/atomic-terminal-account-switch'
import {
  buildClaudeTerminalAccountSwitchPorts,
  type ClaudeTerminalAccountSwitchServices
} from './claude-terminal-account-switch-ports'
import type { OrcaRuntimeService } from './orca-runtime'

const capture: ClaudeTerminalSwitchCapture = {
  operationId: 'op-1',
  terminal: 'orca-terminal-1',
  ptyId: 'pty-1',
  paneKey: 'tab-1:leaf-1',
  sourceAccountId: 'account-source',
  targetAccountId: 'account-target',
  runtime: 'host',
  wslDistro: null,
  cwd: '/repo/worktree',
  sessionId: '11111111-2222-4333-8444-555555555555',
  launchConfig: { agentCommand: 'claude', agentArgs: '', agentEnv: {} },
  platform: 'darwin',
  shell: 'posix',
  capturedAt: 1_000
}

function runtimeShowing(foregroundProcess: string): {
  runtime: OrcaRuntimeService
  prompts: string[]
  keys: unknown[]
} {
  const prompts: string[] = []
  const keys: unknown[] = []
  const runtime = {
    inspectTerminalProcess: async () => ({ foregroundProcess, hasChildProcesses: false }),
    sendTerminal: async (_handle: string, input: unknown) => {
      keys.push(input)
      return { accepted: true }
    },
    sendTerminalAgentPrompt: async (_handle: string, prompt: string) => {
      prompts.push(prompt)
      return { accepted: true }
    }
  } as unknown as OrcaRuntimeService
  return { runtime, prompts, keys }
}

/** The real adapter, with only the preflight that reads vaults on disk stood in for. */
function selfSwitchThrough(
  runtime: OrcaRuntimeService
): ReturnType<typeof runAtomicClaudeTerminalAccountSwitch> {
  const real = buildClaudeTerminalAccountSwitchPorts(
    runtime,
    {} as ClaudeTerminalAccountSwitchServices,
    capture,
    () => {}
  )
  return runAtomicClaudeTerminalAccountSwitch(
    {
      target: { kind: 'handle', terminal: capture.terminal },
      targetAccountId: 'account-target',
      selfSwitch: true
    },
    {
      ...real,
      validateTarget: async () => ({ ok: true, label: 'target@example.com' }),
      prepareTranscript: async () => ({ ok: true, copiedFileCount: 0 }),
      verifyResumeObservability: async () => true
    }
  )
}

async function settle<T>(promise: Promise<T>): Promise<T> {
  let outcome: { value: T } | undefined
  void promise.then((value) => {
    outcome = { value }
  })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(outcome).toBeDefined()
  return outcome!.value
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('self-switch report through the real ports adapter', () => {
  // Claude exited before the wait gave up: the shell would run the report as a command.
  it('types nothing into a pane whose shell is back in front', async () => {
    const { runtime, prompts, keys } = runtimeShowing('zsh')
    const result = await settle(selfSwitchThrough(runtime))
    expect(result.failure?.reason).toBe('source-busy')
    expect(prompts).toEqual([])
    expect(keys).toEqual([])
  })

  it.each(['claude', '/Applications/Orca.app/Contents/MacOS/Orca'])(
    'tells the agent when %s holds the pane',
    async (foreground) => {
      const { runtime, prompts } = runtimeShowing(foreground)
      const real = buildClaudeTerminalAccountSwitchPorts(
        runtime,
        {} as ClaudeTerminalAccountSwitchServices,
        capture,
        () => {}
      )
      await expect(real.reportOutcome({ capture, message: 'Account not switched' })).resolves.toBe(
        true
      )
      expect(prompts).toEqual(['Account not switched'])
    }
  )
})
