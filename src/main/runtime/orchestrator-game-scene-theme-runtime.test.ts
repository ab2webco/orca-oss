import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OrcaRuntimeService } from './orca-runtime'
import { readWorktreeOrcaYaml } from '../worktree-orca-yaml'
import { ORCHESTRATOR_GAME_SCENE_TEMPLATE } from '../../shared/orchestrator-game-scene-authoring'
import type { GlobalSettings } from '../../shared/types'

vi.mock('../worktree-orca-yaml', () => ({ readWorktreeOrcaYaml: vi.fn() }))
vi.mock('../plugins/plugin-game-scene-sources', () => ({
  readPluginGameSceneSources: vi.fn(async () => [])
}))

beforeEach(() => {
  vi.mocked(readWorktreeOrcaYaml).mockReset().mockResolvedValue(null)
})

type GameSettings = Partial<Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>>

function runtimeWith(settings: GameSettings) {
  const writes: [GameSettings, unknown][] = []
  const runtime = new OrcaRuntimeService({
    getSettings: () => settings,
    updateSettings: (updates: GameSettings, options: unknown) => {
      writes.push([updates, options])
    }
  } as never)
  // Why the cast: the worktree map is private, and a real one needs repos on disk.
  const internals = runtime as unknown as { getResolvedWorktreeMap: () => Promise<unknown> }
  vi.spyOn(internals, 'getResolvedWorktreeMap').mockResolvedValue(
    new Map([['w1', { id: 'w1', repoId: 'r1', path: '/repo/w1' }]])
  )
  return { runtime, writes }
}

describe('the scene theme through the runtime', () => {
  it("stores the caller repo's own choice and tells every Settings window", async () => {
    const { runtime, writes } = runtimeWith({ orchestratorGameProjects: { r1: { mode: 'zen' } } })

    await expect(
      runtime.orchestratorGameSceneTheme({ theme: 'Autumn', worktreeId: 'w1' })
    ).resolves.toEqual({ stored: 'Autumn', applied: 'Autumn' })
    expect(writes).toEqual([
      [
        { orchestratorGameProjects: { r1: { mode: 'zen', sceneTheme: 'Autumn' } } },
        { notifyListeners: true }
      ]
    ])
  })

  it("clears this machine's choice and says orca.yaml's still applies", async () => {
    vi.mocked(readWorktreeOrcaYaml).mockResolvedValue({
      scripts: {},
      orchestratorGame: { sceneTheme: 'Frost' }
    })
    const { runtime, writes } = runtimeWith({
      orchestratorGameProjects: { r1: { sceneTheme: 'Autumn' } }
    })

    await expect(
      runtime.orchestratorGameSceneTheme({ theme: null, worktreeId: 'w1' })
    ).resolves.toEqual({ stored: null, applied: 'Frost' })
    expect(readWorktreeOrcaYaml).toHaveBeenCalledWith('/repo/w1', null)
    expect(writes).toEqual([[{ orchestratorGameProjects: {} }, { notifyListeners: true }]])
  })

  it('only reads when no theme is given', async () => {
    const { runtime, writes } = runtimeWith({
      orchestratorGameProjects: { r1: { sceneTheme: 'plain' } }
    })

    await expect(runtime.orchestratorGameSceneTheme({ worktreeId: 'w1' })).resolves.toEqual({
      stored: 'plain',
      applied: 'plain'
    })
    expect(writes).toEqual([])
  })

  it("refuses a name the project's scene lacks, says which themes it has, and writes nothing", async () => {
    const { runtime, writes } = runtimeWith({ orchestratorGameProjects: { r1: {} } })

    const refused = runtime.orchestratorGameSceneTheme({ theme: 'Bogus', worktreeId: 'w1' })

    await expect(refused).rejects.toMatchObject({
      code: 'invalid_argument',
      message: expect.stringContaining('Bogus is not a theme of scene quest (it has Autumn')
    })
    expect(writes).toEqual([])
  })

  it("checks the name against orca.yaml's scene, in any language and case", async () => {
    vi.mocked(readWorktreeOrcaYaml).mockResolvedValue({
      scripts: {},
      orchestratorGame: { scene: 'jrpg' }
    })
    const { runtime } = runtimeWith({})

    await expect(
      runtime.orchestratorGameSceneTheme({ theme: 'lunar', worktreeId: 'w1' })
    ).resolves.toEqual({ stored: 'lunar', applied: 'lunar' })
    await expect(
      runtime.orchestratorGameSceneTheme({ theme: 'Autumn', worktreeId: 'w1' })
    ).rejects.toMatchObject({ code: 'invalid_argument' })
  })

  it("accepts a theme of the scene the lead carried to a member's worktree", async () => {
    const themes = [
      { name: { en: 'Nebula', es: 'Nebulosa' }, weight: 0.4, look: { near: '#3a2f6b' } }
    ]
    const text = JSON.stringify({ ...JSON.parse(ORCHESTRATOR_GAME_SCENE_TEMPLATE), themes })
    const { runtime, writes } = runtimeWith({})
    const internals = runtime as unknown as {
      _orchestrationDb: { getGameSceneForWorktree: (id: string) => unknown }
    }
    internals._orchestrationDb = {
      getGameSceneForWorktree: (id) => (id === 'w1' ? { id: 'acme.space', text } : null)
    }

    await expect(
      runtime.orchestratorGameSceneTheme({ theme: 'nebulosa', worktreeId: 'w1' })
    ).resolves.toEqual({ stored: 'nebulosa', applied: 'nebulosa' })
    expect(writes).toHaveLength(1)
    await expect(
      runtime.orchestratorGameSceneTheme({ theme: 'Autumn', worktreeId: 'w1' })
    ).rejects.toMatchObject({
      code: 'invalid_argument',
      message: expect.stringContaining('not a theme of scene acme.space (it has Nebula')
    })
  })

  it('refuses a caller with no repo and writes nothing', async () => {
    const { runtime, writes } = runtimeWith({})

    await expect(runtime.orchestratorGameSceneTheme({ theme: 'Autumn' })).rejects.toThrow(
      'no_game_project'
    )
    expect(writes).toEqual([])
  })
})
