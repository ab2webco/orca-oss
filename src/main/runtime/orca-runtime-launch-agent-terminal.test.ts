import { describe, expect, it, vi } from 'vitest'
import type { Automation } from '../../shared/automations-types'
import { getAutomationAction } from '../../shared/automation-action'
import { buildHeadlessAutomationAgentLaunchOptions } from '../automations/headless-workspace-create'
import { OrcaRuntimeService } from './orca-runtime'

function createRuntime(opts: { realStartup?: boolean } = {}) {
  const runtime = new OrcaRuntimeService({
    getSettings: () => ({ disabledTuiAgents: [] }),
    getRepo: () => ({ id: 'repo-1', path: '/tmp/repo', connectionId: null })
  } as never)
  const internal = runtime as unknown as {
    resolveWorktreeSelector: ReturnType<typeof vi.fn>
    buildStartupForAgent: ReturnType<typeof vi.fn>
    markLocalWorkspaceTrustedForAgent: ReturnType<typeof vi.fn>
  }
  internal.resolveWorktreeSelector = vi.fn(async () => ({
    id: 'worktree-1',
    repoId: 'repo-1',
    path: '/tmp/worktree-1'
  }))
  if (!opts.realStartup) {
    internal.buildStartupForAgent = vi.fn(() => ({
      agent: 'claude',
      startup: { command: 'claude', env: {} }
    }))
  }
  internal.markLocalWorkspaceTrustedForAgent = vi.fn()
  return runtime
}

/** A fresh Claude in `term_auto` that reaches idle (or not) and takes the turn it is sent. */
function claudeTab(runtime: OrcaRuntimeService, opts: { idle: boolean }) {
  const calls: string[] = []
  vi.spyOn(runtime, 'createTerminal').mockResolvedValue({
    handle: 'term_auto',
    worktreeId: 'worktree-1',
    title: null
  })
  vi.spyOn(runtime, 'waitForTerminal').mockImplementation(async (handle, options) => {
    calls.push(`wait ${options?.condition}`)
    return { handle, condition: 'tui-idle', satisfied: opts.idle, status: 'running' } as never
  })
  vi.spyOn(runtime, 'waitForAgentComposerReady').mockImplementation(async () => {
    calls.push('wait composer')
    return { ready: true, proven: true, state: 'ready', signal: null, waitedMs: 0 } as never
  })
  vi.spyOn(runtime, 'isTerminalStartupCommandWithheld').mockReturnValue(false)
  vi.spyOn(runtime, 'isTerminalRunningAgent').mockResolvedValue(true)
  vi.spyOn(runtime, 'sendTerminalAgentPromptObservingTurn').mockImplementation(
    async (handle, prompt) => {
      calls.push(`send ${handle} ${prompt}`)
      return {
        send: { handle, accepted: true, bytesWritten: prompt.length } as never,
        turnAcceptance: Promise.resolve({ accepted: true, evidence: null, waitedMs: 0 }),
        submit: null
      }
    }
  )
  return calls
}

function agentTeamsAutomation(): Automation {
  return {
    id: 'auto-1',
    name: 'Nightly triage',
    prompt: 'triage the open bugs',
    agentId: 'claude-agent-teams',
    workspaceMode: 'existing',
    workspaceId: 'worktree-1'
  } as Automation
}

function automationLaunchOptions(automation: Automation) {
  const action = getAutomationAction(automation)
  if (action.kind !== 'agent') {
    throw new Error('expected an agent automation')
  }
  return buildHeadlessAutomationAgentLaunchOptions(automation, { title: 'Nightly triage' }, action)
}

describe('launchAgentTerminal', () => {
  it('forwards launch-scoped accounts to the terminal it creates', async () => {
    const runtime = createRuntime()
    const createTerminal = vi
      .spyOn(runtime, 'createTerminal')
      .mockResolvedValue({ handle: 'term_1', worktreeId: 'worktree-1', title: null })

    await runtime.launchAgentTerminal('id:worktree-1', {
      agent: 'claude',
      prompt: 'run',
      claudeAccountId: 'claude-acc'
    })

    expect(createTerminal).toHaveBeenCalledWith(
      'id:worktree-1',
      expect.objectContaining({ claudeAccountId: 'claude-acc' })
    )
    expect(createTerminal.mock.calls[0]?.[1]).not.toHaveProperty('codexAccountId')
  })

  it('submits an Agent Teams automation prompt once Claude is idle and its composer takes input (ORCA-1586)', async () => {
    const runtime = createRuntime({ realStartup: true })
    const calls = claudeTab(runtime, { idle: true })

    const terminal = await runtime.launchAgentTerminal(
      'id:worktree-1',
      automationLaunchOptions(agentTeamsAutomation())
    )

    expect(terminal.handle).toBe('term_auto')
    expect(calls).toEqual(['wait tui-idle', 'wait composer', 'send term_auto triage the open bugs'])
  })

  it('reports an Agent Teams prompt it could not deliver instead of returning a bare tab (ORCA-1586)', async () => {
    const runtime = createRuntime({ realStartup: true })
    const calls = claudeTab(runtime, { idle: false })

    await expect(
      runtime.launchAgentTerminal('id:worktree-1', automationLaunchOptions(agentTeamsAutomation()))
    ).rejects.toThrow(
      'The agent in term_auto started, but its prompt was not delivered: the tab term_auto never reached an idle Claude'
    )
    expect(calls).toEqual(['wait tui-idle'])
  })

  it('types the prompt of a non-Claude stdin-after-start agent once it owns the foreground', async () => {
    const runtime = createRuntime({ realStartup: true })
    vi.spyOn(runtime, 'createTerminal').mockResolvedValue({
      handle: 'term_ante',
      worktreeId: 'worktree-1',
      title: null
    })
    const write = vi.fn(() => true)
    const internal = runtime as unknown as {
      waitForStartupFollowupReady: ReturnType<typeof vi.fn>
      ptyController: { write: typeof write }
    }
    internal.waitForStartupFollowupReady = vi.fn(async () => 'pty-ante')
    internal.ptyController = { write }

    await runtime.launchAgentTerminal('id:worktree-1', { agent: 'ante', prompt: 'summarize' })

    expect(internal.waitForStartupFollowupReady).toHaveBeenCalledWith('term_ante', 'ante')
    expect(write).toHaveBeenCalledWith('pty-ante', 'summarize\r')
  })

  it('launches a bare Claude for an empty prompt without waiting on it', async () => {
    const runtime = createRuntime({ realStartup: true })
    const calls = claudeTab(runtime, { idle: true })

    await runtime.launchAgentTerminal('id:worktree-1', { agent: 'claude-agent-teams', prompt: '' })

    expect(calls).toEqual([])
  })
})
