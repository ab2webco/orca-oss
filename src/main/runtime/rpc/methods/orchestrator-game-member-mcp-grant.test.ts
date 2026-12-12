import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_MEMBER_MCP_GRANT_METHODS } from './orchestrator-game-member-mcp-grant'

function dispatcherWith(handle: (args: unknown) => unknown) {
  const runtime = {
    getRuntimeId: () => 'runtime',
    gameMemberMcpGrant: handle
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({
    runtime,
    methods: ORCHESTRATOR_GAME_MEMBER_MCP_GRANT_METHODS
  })
  return (params: unknown) =>
    dispatcher.dispatch({ id: 'a', authToken: 'test', method: 'game.memberMcpGrant', params })
}

describe('game.memberMcpGrant (ORCA-1669)', () => {
  it('reads a ticket grant when none is sent', async () => {
    const seen: unknown[] = []
    const send = dispatcherWith((args) => {
      seen.push(args)
      return { ticket: 'ORCA-7', known: true, grant: ['plane'], appliesAt: 'next launch or resume' }
    })

    await expect(send({ terminalHandle: 'term_1', ticket: 'ORCA-7' })).resolves.toMatchObject({
      ok: true,
      result: { grant: ['plane'], appliesAt: 'next launch or resume' }
    })
    expect(seen).toEqual([{ worktreeId: undefined, terminalHandle: 'term_1', ticket: 'ORCA-7' }])
  })

  it('passes a list, an empty list (no servers) and null (all servers) on as the new grant', async () => {
    const seen: unknown[] = []
    const send = dispatcherWith((args) => {
      seen.push(args)
      return {}
    })

    for (const grant of [['plane', 'tambora'], [], null]) {
      await send({ ticket: 'ORCA-7', grant })
    }

    expect(seen.map((one) => (one as { grant: unknown }).grant)).toEqual([
      ['plane', 'tambora'],
      [],
      null
    ])
  })

  it('refuses a bad ticket id, an empty name and a list over twenty', async () => {
    const send = dispatcherWith(() => ({}))
    await expect(send({ ticket: '../x' })).resolves.toMatchObject({ ok: false })
    await expect(send({ ticket: 'ORCA-7', grant: [''] })).resolves.toMatchObject({ ok: false })
    await expect(
      send({ ticket: 'ORCA-7', grant: Array.from({ length: 21 }, (_, i) => `s${i}`) })
    ).resolves.toMatchObject({ ok: false })
  })
})
