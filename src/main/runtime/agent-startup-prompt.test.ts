import { describe, expect, it } from 'vitest'
import type { AgentPromptSubmitState } from './agent-prompt-submit-probe'
import type { OrcaRuntimeService } from './orca-runtime'
import { submitAgentStartupPrompt } from './agent-startup-prompt'

function newClaudeTab(opts: {
  idle: boolean
  accepted?: boolean
  /** Probe states read after each retry wait; absent means no probe (an unobserved pane). */
  probeStates?: AgentPromptSubmitState[]
}) {
  const calls: string[] = []
  const states = [...(opts.probeStates ?? [])]
  const runtime = {
    waitForTerminal: async (_handle: string, { condition }: { condition: string }) => {
      calls.push(`wait ${condition}`)
      return { handle: 'term_new', condition, satisfied: opts.idle, status: 'running' }
    },
    waitForAgentComposerReady: async () => {
      calls.push('wait composer')
      return { ready: true, proven: true, state: 'ready', signal: null, waitedMs: 0 }
    },
    isTerminalStartupCommandWithheld: () => false,
    isTerminalRunningAgent: async () => true,
    sendTerminalAgentPromptObservingTurn: async (handle: string, prompt: string) => {
      calls.push(`send ${handle} ${prompt}`)
      return {
        send: { handle, accepted: true, bytesWritten: prompt.length },
        turnAcceptance: Promise.resolve({
          accepted: opts.accepted ?? true,
          evidence: null,
          waitedMs: 0
        }),
        submit: opts.probeStates
          ? {
              state: () => states.shift() ?? 'awaiting-turn',
              pressEnter: async () => {
                calls.push('enter')
                return true
              }
            }
          : null
      }
    }
  }
  return { runtime: runtime as unknown as OrcaRuntimeService, calls }
}

const noSleep = async (): Promise<void> => {}

describe('submitAgentStartupPrompt (ORCA-1580, ORCA-1586)', () => {
  it('submits the prompt only once Claude is idle and its composer takes input', async () => {
    const { runtime, calls } = newClaudeTab({ idle: true })

    await submitAgentStartupPrompt(runtime, 'term_new', '/orca-game:lead fresh')

    expect(calls).toEqual(['wait tui-idle', 'wait composer', 'send term_new /orca-game:lead fresh'])
  })

  it('types nothing and throws when the tab never reached an idle Claude', async () => {
    const { runtime, calls } = newClaudeTab({ idle: false })

    await expect(submitAgentStartupPrompt(runtime, 'term_new', 'go')).rejects.toThrow(
      'never reached an idle Claude'
    )
    expect(calls).toEqual(['wait tui-idle'])
  })

  it('presses Enter again when Claude did not take the turn, and resolves once it does', async () => {
    const { runtime, calls } = newClaudeTab({
      idle: true,
      accepted: false,
      probeStates: ['awaiting-turn', 'turn-seen']
    })

    await submitAgentStartupPrompt(runtime, 'term_new', 'go', { sleep: noSleep })

    expect(calls).toEqual(['wait tui-idle', 'wait composer', 'send term_new go', 'enter'])
  })

  it('throws when Claude never took the turn after the Enter retries', async () => {
    const { runtime, calls } = newClaudeTab({ idle: true, accepted: false, probeStates: [] })

    await expect(
      submitAgentStartupPrompt(runtime, 'term_new', 'go', { sleep: noSleep })
    ).rejects.toThrow('never started a turn after 2 Enter retries')
    expect(calls.filter((call) => call === 'enter')).toHaveLength(2)
  })
})
