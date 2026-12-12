import { describe, expect, it } from 'vitest'
import { ALL_RPC_METHODS } from './index'
import { PLANE_METHODS } from './plane'
import { buildRegistry } from '../core'
import { agentSessionRpcMethods } from '../../../agent-session-adapter/agent-session-rpc-methods'

describe('ALL_RPC_METHODS', () => {
  it('includes every PLANE_METHODS entry exactly once', () => {
    const names = ALL_RPC_METHODS.map((method) => method.name)
    for (const method of PLANE_METHODS) {
      expect(names.filter((name) => name === method.name)).toHaveLength(1)
    }
  })

  it('serves the structured chat methods the upstream v1.4.304 chat UI calls', () => {
    const names = ALL_RPC_METHODS.map((method) => method.name)
    for (const method of agentSessionRpcMethods()) {
      expect(names.filter((name) => name === method.name)).toHaveLength(1)
    }
    expect(names).toContain('agentSession.subscribe')
  })

  it('builds a registry without duplicate method names', () => {
    expect(() => buildRegistry(ALL_RPC_METHODS)).not.toThrow()
  })
})
