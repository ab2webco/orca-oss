// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { agentCliCardGate, agentCliQuietInE2E } from './AgentCliUpdateNotices'

type GateState = Parameters<typeof agentCliCardGate>[0]

function stateWith(mode: 'remind' | undefined): GateState {
  return {
    agentCliUpdates: new Map([['', { runs: {} }]]),
    settings: { agentCliUpdateMode: mode },
    orcaProfileAuthStatus: null
  } as unknown as GateState
}

describe('agentCliCardGate in E2E', () => {
  it('shows no card while no mode was chosen, so a runner with an old CLI opens no notice', () => {
    expect(agentCliCardGate(stateWith(undefined), true)).toBeNull()
    expect(agentCliCardGate(stateWith(undefined), false)).not.toBeNull()
  })

  it('shows the card once a spec chose a mode', () => {
    expect(agentCliCardGate(stateWith('remind'), true)).toBe('standard')
  })
})

describe('agentCliQuietInE2E', () => {
  it('stops the hourly local check too, until a mode is chosen', () => {
    expect(agentCliQuietInE2E(stateWith(undefined).settings, true)).toBe(true)
    expect(agentCliQuietInE2E(stateWith('remind').settings, true)).toBe(false)
    expect(agentCliQuietInE2E(stateWith(undefined).settings, false)).toBe(false)
  })
})
