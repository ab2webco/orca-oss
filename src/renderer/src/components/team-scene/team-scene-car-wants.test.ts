import { describe, expect, it } from 'vitest'
import type { TeamSceneLeg } from '../../../../shared/team-scene/team-scene-ride-legs'
import { teamSceneCarWants } from './use-team-scene-ride-legs'

// ORCA-1692: the lead and the steward share one car; one waits, nobody doubles or pops in.
const home: TeamSceneLeg = { stage: 'home' }
const out = (away: string): TeamSceneLeg => ({
  stage: 'there',
  home: '',
  away,
  member: 'x',
  at: 0
})
const a = { floor: 'a', member: 'x' }
const b = { floor: 'b', member: 'y' }

describe('teamSceneCarWants', () => {
  it('sends the lead first when both want the car', () => {
    const legs = { lead: home, advisor: home, steward: home }
    expect(teamSceneCarWants({ lead: a, advisor: null, steward: b }, legs)).toMatchObject({
      lead: a,
      steward: null
    })
  })
  it('holds the lead while the steward is out, and the steward while the lead is out', () => {
    const stewardOut = { lead: home, advisor: home, steward: out('b') }
    expect(teamSceneCarWants({ lead: a, advisor: null, steward: b }, stewardOut)).toMatchObject({
      lead: null,
      steward: b
    })
    const leadOut = { lead: out('a'), advisor: home, steward: home }
    expect(teamSceneCarWants({ lead: a, advisor: null, steward: b }, leadOut)).toMatchObject({
      lead: a,
      steward: null
    })
  })
})
