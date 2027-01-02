import { describe, expect, it } from 'vitest'
import { teamMemberCardLine } from './team-card-line'

const card = (sameTicketAs?: { name: string; free: boolean }) =>
  ({
    status: 'idle',
    needsYou: false,
    ask: null,
    condition: 'asleep',
    liveAction: null,
    pr: null,
    sameTicketAs
  }) as Parameters<typeof teamMemberCardLine>[0]

describe('a card line for a ticket two members hold', () => {
  it('says which member is live and that Stop and remove frees this one', () => {
    const line = teamMemberCardLine(card({ name: 'ORCA-900 on second host', free: true }))

    expect(line.text).toMatch(
      /ORCA-900 on second host, the live one: Stop and remove frees this one/
    )
    expect(line.attention).toBe(false)
  })

  it('names the other holder without the offer when this one is not less live', () => {
    const line = teamMemberCardLine(card({ name: 'ORCA-900', free: false }))

    expect(line.text).toMatch(/Ticket also held by ORCA-900$/)
  })

  it('is unchanged without a second holder', () => {
    expect(teamMemberCardLine(card()).text).not.toMatch(/held by/)
  })
})
