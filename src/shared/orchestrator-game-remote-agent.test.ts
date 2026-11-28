import { describe, expect, it } from 'vitest'
import type { AgentStatusIpcPayload } from './agent-status-types'
import { parseRemoteMemberAgent, remoteMemberAgentOf } from './orchestrator-game-remote-agent'
import { gameMemberModelTextOf } from './team-panel-agent-model'

const entry = (overrides: Partial<AgentStatusIpcPayload> = {}): AgentStatusIpcPayload => ({
  paneKey: 'tab:817',
  state: 'working',
  prompt: 'install the Android SDK',
  agentType: 'claude',
  connectionId: null,
  receivedAt: 1_000,
  stateStartedAt: 900,
  ...overrides
})

describe("a remote member's relayed agent reading (ORCA-837)", () => {
  it("reads the pane's latest hook event", () => {
    expect(remoteMemberAgentOf([entry({ paneKey: 'other' }), entry()], 'tab:817')).toEqual({
      state: 'working',
      agentType: 'claude',
      updatedAt: 1_000,
      stateStartedAt: 900
    })
  })

  it('reads nothing for an unknown pane or a reading only restored from disk', () => {
    expect(remoteMemberAgentOf([entry()], null)).toBeNull()
    expect(remoteMemberAgentOf([entry()], 'tab:other')).toBeNull()
    expect(remoteMemberAgentOf([entry({ restoredUnconfirmed: true })], 'tab:817')).toBeNull()
  })

  it('accepts what a host relayed and drops what it cannot trust', () => {
    expect(
      parseRemoteMemberAgent({
        state: 'done',
        agentType: 'codex',
        updatedAt: 5,
        limit: { resetsAt: null }
      })
    ).toEqual({
      state: 'done',
      agentType: 'codex',
      updatedAt: 5,
      limit: { resetsAt: null }
    })
    expect(parseRemoteMemberAgent({ state: 'blocked', updatedAt: 5, limit: 'soon' })).toEqual({
      state: 'blocked',
      agentType: null,
      updatedAt: 5
    })
    expect(parseRemoteMemberAgent(undefined)).toBeNull()
  })

  it("keeps a host's word that the member's account logged out (ORCA-907)", () => {
    expect(
      parseRemoteMemberAgent({
        state: 'done',
        updatedAt: 5,
        limit: { resetsAt: null, loggedOut: true }
      })?.limit
    ).toEqual({ resetsAt: null, loggedOut: true })
    expect(
      parseRemoteMemberAgent({ state: 'done', updatedAt: 5, limit: { resetsAt: 7, loggedOut: 1 } })
        ?.limit
    ).toEqual({ resetsAt: 7 })
    // Why (ORCA-1487): a fresh reading clears a usage stop but never a spend cap, so the flag must survive the hop.
    expect(
      parseRemoteMemberAgent({
        state: 'done',
        updatedAt: 5,
        limit: { resetsAt: null, spend: true }
      })?.limit
    ).toEqual({ resetsAt: null, spend: true })
  })

  // Why (ORCA-864): automatic release tells a chained member's later turn from the one that reported.
  it('keeps a relayed state start, which an older host omits', () => {
    const start = (stateStartedAt: unknown) =>
      parseRemoteMemberAgent({ state: 'done', updatedAt: 5, stateStartedAt })?.stateStartedAt
    expect(start(4)).toBe(4)
    expect(start(undefined)).toBeUndefined()
    expect(start('4')).toBeUndefined()
  })

  it("keeps a relayed account's provider and email, never an id (ORCA-798)", () => {
    const relayed = (account: unknown) =>
      parseRemoteMemberAgent({ state: 'working', updatedAt: 5, account })?.account
    expect(relayed({ provider: 'claude', email: 'ana@koombea.com', id: 'imac-ana' })).toEqual({
      provider: 'claude',
      email: 'ana@koombea.com'
    })
    expect(relayed({ provider: 'gemini', email: 'ana@koombea.com' })).toBeUndefined()
    expect(relayed({ provider: 'codex' })).toBeUndefined()
    expect(parseRemoteMemberAgent({ state: 'sleeping', updatedAt: 5 })).toBeNull()
    expect(parseRemoteMemberAgent({ state: 'working', updatedAt: Number.NaN })).toBeNull()
  })

  it('keeps a relayed global login only when no account came with it (ORCA-891)', () => {
    const relayed = (extra: Record<string, unknown>) =>
      parseRemoteMemberAgent({ state: 'working', updatedAt: 5, ...extra })
    expect(relayed({ globalLogin: true })?.globalLogin).toBe(true)
    expect(relayed({ globalLogin: 'yes' })?.globalLogin).toBeUndefined()
    expect(
      relayed({ globalLogin: true, account: { provider: 'claude', email: 'ana@koombea.com' } })
    ).not.toHaveProperty('globalLogin')
  })
})

describe("a remote member's relayed activity and model (ORCA-933)", () => {
  it("reads the tool the pane's hooks say it runs", () => {
    expect(remoteMemberAgentOf([entry({ toolName: 'Bash' })], 'tab:817')?.toolName).toBe('Bash')
    expect(remoteMemberAgentOf([entry()], 'tab:817')).not.toHaveProperty('toolName')
    expect(
      remoteMemberAgentOf([entry({ toolInput: 'gh pr checks 912' })], 'tab:817')?.toolInput
    ).toBe('gh pr checks 912')
    expect(remoteMemberAgentOf([entry()], 'tab:817')).not.toHaveProperty('toolInput')
  })

  it('keeps a relayed tool, Jev report and model with its source, and drops what it cannot read', () => {
    const relayed = (extra: Record<string, unknown>) =>
      parseRemoteMemberAgent({ state: 'working', updatedAt: 5, ...extra })
    expect(relayed({ toolName: 'Bash' })?.toolName).toBe('Bash')
    expect(relayed({ toolName: 7 })).not.toHaveProperty('toolName')
    expect(relayed({ toolInput: 'vitest run\u001b[0m' })?.toolInput).toBe('vitest run')
    expect(relayed({ toolInput: 7 })).not.toHaveProperty('toolInput')
    expect(
      relayed({
        advisor: {
          model: 'Opus 5.5',
          effort: 'medium',
          pinned: { model: true, effort: false },
          previous: { model: 'Sonnet 5.5', effort: 'medium' }
        }
      })?.advisor
    ).toEqual({
      model: 'Opus 5.5',
      effort: 'medium',
      pinned: { model: true, effort: false },
      previous: { model: 'Sonnet 5.5', effort: 'medium' }
    })
    expect(relayed({ advisor: { model: 3 } })).not.toHaveProperty('advisor')
    expect(
      relayed({ launch: { model: 'Opus 5.5', effort: 'high', source: 'session' } })?.launch
    ).toEqual({
      model: 'Opus 5.5',
      effort: 'high',
      source: 'session'
    })
    expect(
      relayed({ launch: { model: 'Opus 5.5', effort: null, source: 'guess' } })?.launch
    ).toEqual({
      model: 'Opus 5.5',
      effort: null
    })
    expect(relayed({ launch: { model: null, effort: null } })).not.toHaveProperty('launch')
  })
})

describe("a remote member's served model and Jev's credit (ORCA-851)", () => {
  it('crosses the relay whole, so the home card credits Jev with the switch', () => {
    const relayed = parseRemoteMemberAgent({
      state: 'working',
      updatedAt: 5,
      launch: { model: 'Opus 5.5', effort: 'high', source: 'session' },
      advisor: {
        model: 'Opus 5.5',
        effort: 'high',
        pinned: { model: false, effort: false },
        routedModel: 'claude-opus-5-5',
        sessionModel: 'claude-sonnet-5-5',
        line: 'jev · model: Opus 5.5 · high effort · code floor (Jev: code)'
      }
    })
    expect(relayed && gameMemberModelTextOf(relayed)).toEqual({
      model: 'Sonnet 5.5 → Opus 5.5 · high',
      modelBy: 'code floor (Jev: code)'
    })
  })

  it('names the model alone from an older host that relays no Jev detail', () => {
    const relayed = parseRemoteMemberAgent({
      state: 'working',
      updatedAt: 5,
      launch: { model: 'Sonnet 5.5', effort: 'medium' }
    })
    expect(relayed && gameMemberModelTextOf(relayed)).toEqual({
      model: 'Sonnet 5.5 · medium',
      modelBy: null
    })
  })
})
