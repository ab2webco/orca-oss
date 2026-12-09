import { describe, expect, it } from 'vitest'
import { buildOrchestratorGameState } from './orchestrator-game-state-builder'

const none = async () => null

const stateWith = (projects?: Record<string, { sceneTheme?: string }>) =>
  buildOrchestratorGameState({
    settings: { orchestratorGameProjects: projects },
    worktree: {
      id: 'r1::/w',
      repoId: 'r1',
      path: '/w',
      branch: 'main',
      displayName: 'w',
      linkedWorkItem: null
    },
    agents: [],
    leaderPaneKey: null,
    readReview: none,
    readPlane: none,
    readLinear: none
  })

describe('the scene theme the game state hands the band and the panel', () => {
  it("publishes the project's chosen theme", async () => {
    expect((await stateWith({ r1: { sceneTheme: 'Autumn' } })).config.sceneTheme).toBe('Autumn')
  })

  // Why absent, not null: an older mod and the e2e deep-equals see the config they always saw.
  it('leaves it out while the scene rotates by day', async () => {
    expect('sceneTheme' in (await stateWith()).config).toBe(false)
  })

  it('warns about a name the scene lacks, which keeps the rotation, and not about one it has', async () => {
    const unknown = await stateWith({ r1: { sceneTheme: 'Autum' } })
    expect(unknown.warnings).toContain(
      'orchestratorGame.sceneTheme Autum is not a theme of scene quest (it has Autumn, Otoño, Frost, Escarcha); drawing the theme of the day'
    )
    expect((await stateWith({ r1: { sceneTheme: 'Autumn' } })).warnings).toEqual(
      (await stateWith()).warnings
    )
  })
})
