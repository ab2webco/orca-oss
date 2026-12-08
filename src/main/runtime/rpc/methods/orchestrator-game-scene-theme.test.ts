import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_SCENE_THEME_METHODS } from './orchestrator-game-scene-theme'

describe('game.sceneTheme RPC', () => {
  it('stores a name, clears with null, reads with none, and refuses an empty name', async () => {
    const calls: unknown[] = []
    const runtime = {
      getRuntimeId: () => 'runtime',
      orchestratorGameSceneTheme: async (args: unknown) => {
        calls.push(args)
        return { stored: null, applied: null }
      }
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: ORCHESTRATOR_GAME_SCENE_THEME_METHODS
    })
    const send = (params: unknown) =>
      dispatcher.dispatch({ id: 't', authToken: 'test', method: 'game.sceneTheme', params })

    await expect(send({ theme: ' Autumn ', worktreeId: 'w1' })).resolves.toMatchObject({ ok: true })
    await expect(send({ theme: null, worktreeId: 'w1' })).resolves.toMatchObject({ ok: true })
    await expect(send({ worktreeId: 'w1' })).resolves.toMatchObject({ ok: true })
    await expect(send({ theme: '  ' })).resolves.toMatchObject({ ok: false })
    expect(calls).toEqual([
      { theme: 'Autumn', worktreeId: 'w1', terminalHandle: undefined },
      { theme: null, worktreeId: 'w1', terminalHandle: undefined },
      { theme: undefined, worktreeId: 'w1', terminalHandle: undefined }
    ])
  })
})
