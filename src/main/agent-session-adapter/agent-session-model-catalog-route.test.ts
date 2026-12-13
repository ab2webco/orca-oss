import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionOptionMethods } from './agent-session-option-methods'
import { claudeModelCatalogProbe } from './claude-model-catalog-probe'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

const LISTED = { origin: 'probe' as const, models: [], fetchedAt: 5 }

function catalogCall() {
  const registry = new ClaudeStructuredSessionRegistry(() => {
    throw new Error('no session is created here')
  })
  const method = agentSessionOptionMethods(registry).find(
    (m) => m.name === 'agentSession.modelCatalog'
  ) as RpcAnyMethod
  return (params: unknown) =>
    method.handler(method.params!.parse(params), {} as RpcContext, () => {})
}

describe('agentSession.modelCatalog without a session', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("answers with the account's listing, passing the picker's wait and relist on", async () => {
    const read = vi.spyOn(claudeModelCatalogProbe, 'read').mockResolvedValue(LISTED)
    const call = catalogCall()
    await expect(call({ agent: 'claude', waitForListing: true, relist: true })).resolves.toBe(
      LISTED
    )
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({ agent: 'claude', waitForListing: true, relist: true })
    )
  })

  it('never lists Claude for another agent', async () => {
    const read = vi.spyOn(claudeModelCatalogProbe, 'read').mockResolvedValue(LISTED)
    await expect(catalogCall()({ agent: 'codex' })).resolves.toEqual({ origin: 'unknown' })
    expect(read).not.toHaveBeenCalled()
  })
})
