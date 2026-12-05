import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from './orca-runtime'
import { submitFreshLeadPrompt } from './orchestrator-game-fresh-lead-prompt'

function newLeadTab(opts: { idle: boolean }) {
  const calls: string[] = []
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
        turnAcceptance: Promise.resolve({ accepted: true, evidence: null, waitedMs: 0 }),
        submit: null
      }
    }
  }
  return { runtime: runtime as unknown as OrcaRuntimeService, calls }
}

describe('submitFreshLeadPrompt (ORCA-1580)', () => {
  it('submits the lead skill only once Claude is idle and its composer takes input', async () => {
    const { runtime, calls } = newLeadTab({ idle: true })

    await submitFreshLeadPrompt(runtime, 'term_new')

    expect(calls).toEqual(['wait tui-idle', 'wait composer', 'send term_new /orca-game:lead fresh'])
  })

  it('types nothing and throws when the tab never reached an idle Claude', async () => {
    const { runtime, calls } = newLeadTab({ idle: false })

    await expect(submitFreshLeadPrompt(runtime, 'term_new')).rejects.toThrow(
      'never reached an idle Claude'
    )
    expect(calls).toEqual(['wait tui-idle'])
  })
})
