import { describe, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_SCENE_THEME_METHODS } from './orchestrator-game-scene-theme'
import { ORCHESTRATOR_GAME_SCENE_TEMPLATE } from '../../../../shared/orchestrator-game-scene-authoring'

const plugins = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('../../../plugins/plugin-game-scene-sources', () => ({
  readPluginGameSceneSources: plugins.read
}))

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

  it("carries the runtime's refusal of an unknown theme as invalid_argument with its message", async () => {
    const refusal =
      'orchestratorGame.sceneTheme Bogus is not a theme of scene quest (it has Autumn)'
    const runtime = {
      getRuntimeId: () => 'runtime',
      orchestratorGameSceneTheme: async () => {
        throw Object.assign(new Error(refusal), { code: 'invalid_argument' })
      }
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: ORCHESTRATOR_GAME_SCENE_THEME_METHODS
    })

    await expect(
      dispatcher.dispatch({
        id: 't',
        authToken: 'test',
        method: 'game.sceneTheme',
        params: { theme: 'Bogus', worktreeId: 'w1' }
      })
    ).resolves.toMatchObject({ ok: false, error: { code: 'invalid_argument', message: refusal } })
  })
})

describe('game.sceneThemes RPC', () => {
  it("names a running plugin scene's themes, and answers null for a scene no plugin serves", async () => {
    const themes = [
      { name: { en: 'Nebula', es: 'Nebulosa' }, weight: 0.4, look: { near: '#3a2f6b' } }
    ]
    const text = JSON.stringify({ ...JSON.parse(ORCHESTRATOR_GAME_SCENE_TEMPLATE), themes })
    plugins.read.mockResolvedValue([{ pluginId: 'acme.space', id: 'orbit', text }])
    const runtime = { getRuntimeId: () => 'runtime' } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: ORCHESTRATOR_GAME_SCENE_THEME_METHODS
    })
    const send = (params: unknown) =>
      dispatcher.dispatch({ id: 't', authToken: 'test', method: 'game.sceneThemes', params })

    await expect(send({ sceneId: 'acme.space/orbit' })).resolves.toMatchObject({
      ok: true,
      result: { themes: [{ name: { en: 'Nebula', es: 'Nebulosa' } }] }
    })
    await expect(send({ sceneId: 'acme.space/gone' })).resolves.toMatchObject({
      ok: true,
      result: { themes: null }
    })
    await expect(send({ sceneId: '' })).resolves.toMatchObject({ ok: false })
  })
})
