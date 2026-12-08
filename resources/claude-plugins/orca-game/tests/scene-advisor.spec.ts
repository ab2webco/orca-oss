import { describe, expect, it } from 'vitest'

import { REFEREE } from '../hooks/advisor-art'
import { castOf } from '../hooks/scenes/cast-shape'

describe('the referee', () => {
  it('is a cast advisor the game itself would accept from a scene file', () => {
    expect(castOf(JSON.parse(JSON.stringify({ advisor: REFEREE })))?.advisor).toEqual(REFEREE)
    expect(REFEREE.name).toMatchObject({ en: 'Referee', es: 'Árbitro' })
  })
})
