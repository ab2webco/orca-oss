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
    expect(leadHomeStatusOf(lead(), false)).toEqual({ text: 'Working', asks: false })
    expect(leadHomeStatusOf(lead({ condition: 'idle', status: 'idle' }), false)).toEqual({
      text: 'Ready',
      asks: false
    })
    const asking = lead({
      ownerAsk: { id: 'q1', ticket: 'ORCA-1652', question: 'Ship?' }
    } as Partial<TeamLeadCard>)
    expect(leadHomeStatusOf(asking, false)).toEqual({ text: 'Waiting for you', asks: true })
  })

  it('says launches are paused under a STOP, and that Orca cannot see an unproven lead', () => {
    expect(leadHomeStatusOf(lead(), true)).toEqual({ text: 'Launches paused', asks: false })
    expect(leadHomeStatusOf(lead({ unproven: true }), false)).toEqual({
      text: 'Not seen running',
      asks: false
    })
  })
})
