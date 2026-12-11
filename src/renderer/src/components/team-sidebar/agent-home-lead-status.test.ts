import { describe, expect, it } from 'vitest'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'
import { leadHomeStatusOf } from './agent-home-lead-status'

const lead = (overrides: Partial<TeamLeadCard> = {}): TeamLeadCard =>
  ({
    status: 'working',
    condition: 'working',
    ownerAsk: null,
    liveAction: null,
    waitingOn: 0,
    unproven: false,
    ...overrides
  }) as TeamLeadCard

// ORCA-1652: the owner reads one plain word under the lead's name, never a ticket or a sentence.
describe('leadHomeStatusOf', () => {
  it('reads Working, Ready or Waiting for you, without the ticket of the question', () => {
    expect(leadHomeStatusOf(lead(), null)).toEqual({ text: 'Working', asks: false })
    expect(leadHomeStatusOf(lead({ condition: 'idle', status: 'idle' }), null)).toEqual({
      text: 'Ready',
      asks: false
    })
    const asking = lead({
      ownerAsk: { id: 'q1', ticket: 'ORCA-1652', question: 'Ship?' }
    } as Partial<TeamLeadCard>)
    expect(leadHomeStatusOf(asking, null)).toEqual({ text: 'Waiting for you', asks: true })
  })

  // Why: the owner asked that who set STOP, and when, is never lost from the pause line.
  it('says who set a STOP and when, naming the lead by its name', () => {
    const since = new Date(2026, 11, 10, 19, 40).toISOString()
    const clock = new Date(since).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit'
    })
    expect(leadHomeStatusOf(lead(), { since, by: 'lead' }, 'Alfred').text).toBe(
      `Launches paused · by Alfred, ${clock}`
    )
    expect(leadHomeStatusOf(lead(), { since: null, by: 'owner' }, 'Alfred').text).toBe(
      'Launches paused · by owner'
    )
  })

  it('says launches are paused under a STOP, and that Orca cannot see an unproven lead', () => {
    expect(leadHomeStatusOf(lead(), { since: null, by: null })).toEqual({
      text: 'Launches paused',
      asks: false
    })
    expect(leadHomeStatusOf(lead({ unproven: true }), null)).toEqual({
      text: 'Not seen running',
      asks: false
    })
  })
})
