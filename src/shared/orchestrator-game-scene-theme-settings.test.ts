import { describe, expect, it } from 'vitest'

import { withOrchestratorGameProjectSceneTheme } from './orchestrator-game-scene-theme-settings'

describe('withOrchestratorGameProjectSceneTheme', () => {
  it("stores and clears this machine's choice, keeping the repo's other keys", () => {
    const stored = withOrchestratorGameProjectSceneTheme({ r1: { mode: 'zen' } }, 'r1', 'Frost')
    expect(stored).toEqual({ r1: { mode: 'zen', sceneTheme: 'Frost' } })
    expect(withOrchestratorGameProjectSceneTheme(stored, 'r1', null)).toEqual({
      r1: { mode: 'zen' }
    })
    expect(
      withOrchestratorGameProjectSceneTheme({ r1: { sceneTheme: 'Frost' } }, 'r1', null)
    ).toEqual({})
  })
})
