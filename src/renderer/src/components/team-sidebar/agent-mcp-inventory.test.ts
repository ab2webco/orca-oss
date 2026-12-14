import { describe, expect, it } from 'vitest'
import { agentMcpParamsOf, agentMcpViewOf } from './agent-mcp-inventory'

describe('agentMcpParamsOf', () => {
  it("asks this host for a local agent's servers, with its agent, account and project", () => {
    expect(
      agentMcpParamsOf(
        {
          agentType: 'claude',
          account: { provider: 'claude', email: 'a@example.test', usedPercent: null, id: 'acc-1' },
          host: { kind: 'local' }
        },
        'repo-1'
      )
    ).toEqual({ agent: 'claude', claudeAccountId: 'acc-1', repo: 'repo-1' })
  })

  it('asks the paired host by name for a remote agent, by its account email, without this window’s project', () => {
    expect(
      agentMcpParamsOf(
        {
          agentType: 'claude',
          account: { provider: 'claude', email: 'b@example.test', usedPercent: null },
          host: { kind: 'remote', name: 'imac', environmentId: 'env-1', reachable: true }
        },
        'repo-1'
      )
    ).toEqual({ agent: 'claude', account: 'b@example.test', on: 'imac' })
  })
})

describe('agentMcpViewOf', () => {
  it('lists servers and claude.ai connectors apart, sorted, with the account read', () => {
    expect(
      agentMcpViewOf({
        checked: true,
        servers: ['plane', 'engram'],
        connectors: ['claude.ai Gmail'],
        account: 'a@example.test'
      })
    ).toEqual({
      kind: 'listed',
      servers: ['engram', 'plane'],
      connectors: ['claude.ai Gmail'],
      account: 'a@example.test'
    })
  })

  it('carries the reason the host gave when it could not read them', () => {
    expect(agentMcpViewOf({ checked: false, reason: 'runs its agents over SSH' })).toEqual({
      kind: 'unread',
      reason: 'runs its agents over SSH'
    })
  })

  it('treats a malformed answer from another build as unread rather than empty', () => {
    expect(agentMcpViewOf({ checked: true })).toEqual({ kind: 'unread', reason: null })
    expect(agentMcpViewOf(null)).toEqual({ kind: 'unread', reason: null })
  })
})
