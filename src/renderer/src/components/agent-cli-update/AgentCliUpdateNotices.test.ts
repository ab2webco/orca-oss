// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { agentCliCardGate } from './AgentCliUpdateNotices'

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
