import { describe, expect, it } from 'vitest'
import { AGENT_STATUS_MAX_SUBAGENTS, type AgentStatusIpcPayload } from './agent-status-types'
import { parseRemoteMemberAgent, remoteMemberAgentOf } from './orchestrator-game-remote-agent'
import { gameSubagentsOf, parseGameSubagents } from './orchestrator-game-subagents'

const REVIEWER = {
  id: 'a1',
  agentType: 'code-reviewer',
  description: 'Review the diff',
  state: 'working' as const,
  startedAt: 900
}

const entry = (overrides: Partial<AgentStatusIpcPayload> = {}): AgentStatusIpcPayload => ({
  paneKey: 'tab:1012',
  state: 'working',
  prompt: 'ship it',
  agentType: 'claude',
  connectionId: null,
  receivedAt: 1_000,
  stateStartedAt: 800,
  subagents: [REVIEWER],
  ...overrides
})

describe("a pane's subagents in game.state (ORCA-1012)", () => {
  it("reads the pane's live subagents from its hooks", () => {
    const entries = [entry({ paneKey: 'other', subagents: [] }), entry()]
    expect(gameSubagentsOf(entries, 'tab:1012')).toEqual([expect.objectContaining(REVIEWER)])
  })

  it('reads none for a pane with none, an unknown pane, or one only restored from disk', () => {
    expect(gameSubagentsOf([entry({ subagents: undefined })], 'tab:1012')).toBeNull()
    expect(gameSubagentsOf([entry()], 'tab:other')).toBeNull()
    expect(gameSubagentsOf([entry({ restoredUnconfirmed: true })], 'tab:1012')).toBeNull()
  })

  it('keeps what a host relayed as any agent status is kept, and drops what it cannot read', () => {
    const many = Array.from({ length: AGENT_STATUS_MAX_SUBAGENTS + 5 }, (_, at) => ({
      id: `a${at}`,
      state: 'idle',
      startedAt: at
    }))
    expect(parseGameSubagents(many)).toHaveLength(AGENT_STATUS_MAX_SUBAGENTS)
    expect(
      parseGameSubagents([{ id: 'a1', state: 'exploding', startedAt: 1 }, { state: 'working' }])
    ).toBeNull()
    expect(parseGameSubagents('a1')).toBeNull()
  })

  it("crosses a paired host's relay whole, and reads absent from an older host", () => {
    const hosted = remoteMemberAgentOf([entry()], 'tab:1012')
    expect(hosted?.subagents).toEqual([expect.objectContaining(REVIEWER)])
    const relayed = parseRemoteMemberAgent(JSON.parse(JSON.stringify(hosted)))
    expect(relayed?.subagents).toEqual([expect.objectContaining(REVIEWER)])

    const older = parseRemoteMemberAgent({ state: 'working', updatedAt: 5 })
    expect(older).not.toBeNull()
    expect(older).not.toHaveProperty('subagents')
  })
})
