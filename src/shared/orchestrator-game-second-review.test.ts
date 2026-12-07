import { describe, expect, it } from 'vitest'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import { parseOrchestratorGameLayer } from './orchestrator-game-config'
import { withGameSecondReview } from './orchestrator-game-second-review'

const POLICY = { approver: 'lead', ownerWaits: 'over-lines', overLines: 400, autoReview: true }

describe('orchestratorGame.secondReview (ORCA-1615)', () => {
  it('sits at the top level and leaves mergePolicy parsed whole beside it', () => {
    const parsed = parseOrchestratorGameLayer({
      secondReview: true,
      orchestrator: { mergePolicy: POLICY }
    })

    expect(parsed.warnings).toEqual([])
    expect(parsed.layer.secondReview).toBe(true)
    expect(parsed.layer.orchestrator?.mergePolicy).toEqual(POLICY)
  })

  it('costs an older Orca only a warning: an unknown top-level key keeps mergePolicy', () => {
    // Why another key: an Orca from before this change knows secondReview as nothing else.
    const older = parseOrchestratorGameLayer({
      someLaterSetting: true,
      orchestrator: { mergePolicy: POLICY }
    })

    expect(older.warnings).toEqual(['orchestratorGame.someLaterSetting is not a known setting'])
    expect(older.layer.orchestrator?.mergePolicy).toEqual(POLICY)
  })

  it('reaches the lead only when on, a later layer winning, and warns on a non-boolean', () => {
    const on = parseOrchestratorGameLayer({ secondReview: true }).layer
    const off = parseOrchestratorGameLayer({ secondReview: false }).layer

    expect(withGameSecondReview(DEFAULT_GAME_LEAD, [undefined, on]).secondReview).toBe(true)
    expect(withGameSecondReview(DEFAULT_GAME_LEAD, [on, off])).not.toHaveProperty('secondReview')
    expect(withGameSecondReview(DEFAULT_GAME_LEAD, [])).toBe(DEFAULT_GAME_LEAD)
    expect(parseOrchestratorGameLayer({ secondReview: 'codex' }).warnings).toEqual([
      'orchestratorGame.secondReview must be true or false'
    ])
  })
})
