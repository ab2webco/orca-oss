// Ours: upstream's version checks its permission tiers, which this RPC layer does not have; this
// one checks the methods the renderer calls are served and the update stream ends cleanly.
import { expect, it, vi } from 'vitest'

const { finished } = vi.hoisted(() => ({ finished: new Set<(agent: string) => void>() }))
vi.mock('../../../../agent-cli-update/agent-cli-update-service', () => ({
  checkAgentCliUpdates: vi.fn(async () => ({ updates: [], current: [] })),
  runAgentCliUpdate: vi.fn(),
  onAgentCliUpdateFinished: (listener: (agent: string) => void) => {
    finished.add(listener)
    return () => finished.delete(listener)
  }
}))

import { ALL_RPC_METHODS } from '../index'
import { AGENT_CLI_UPDATE_METHODS } from './agent-cli-update'

it('serves every method the renderer and the auto-updater call', () => {
  const served = new Set(ALL_RPC_METHODS.map((method) => method.name))
  for (const name of [
    'agentCliUpdate.check',
    'agentCliUpdate.run',
    'agentCliUpdate.subscribe',
    'agentCliUpdate.autoPlan',
    'agentCliUpdate.autoRun',
    'agentCliUpdate.autoResult'
  ]) {
    expect(served.has(name)).toBe(true)
  }
})

it('streams each finished update and stops listening when the subscription ends', async () => {
  const subscribe = AGENT_CLI_UPDATE_METHODS.find((m) => m.name === 'agentCliUpdate.subscribe')
  let cleanup: (() => void) | undefined
  const runtime = {
    registerSubscriptionCleanup: (_id: string, fn: () => void) => {
      cleanup = fn
    }
  }
  const emitted: unknown[] = []
  const done = (subscribe as { handler: (...args: unknown[]) => Promise<void> }).handler(
    null,
    { runtime, connectionId: 'conn-1' },
    (frame: unknown) => emitted.push(frame)
  )
  expect(emitted).toEqual([{ agent: null }])
  for (const listener of finished) {
    listener('claude')
  }
  expect(emitted).toEqual([{ agent: null }, { agent: 'claude' }])
  cleanup?.()
  await done
  expect(finished.size).toBe(0)
})
