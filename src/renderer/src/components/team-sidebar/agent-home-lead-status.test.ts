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
  it('reads Working or Ready, and leaves the owner question to Needs you', () => {
    expect(leadHomeStatusOf(lead(), null)).toEqual({ text: 'Working' })
    expect(leadHomeStatusOf(lead({ condition: 'idle', status: 'idle' }), null)).toEqual({
      text: 'Ready'
    })
    const asking = lead({
      status: 'attention',
      condition: 'idle',
      ownerAsk: { id: 'q1', ticket: 'ORCA-1652', question: 'Ship?' }
    } as Partial<TeamLeadCard>)
    expect(leadHomeStatusOf(asking, null)).toEqual({ text: 'Ready' })
  })

  // ORCA-1783: the left row said "Waiting on 3 agents" while this Home said "Ready".
  it('says a lead whose turn ended is waiting on its working members, as its Team row does', () => {
    const coordinating = lead({ condition: 'idle', status: 'idle', waitingOn: 3 })
    expect(leadHomeStatusOf(coordinating, null)).toEqual({ text: 'Waiting on 3 agents' })
    const asking = lead({
      condition: 'idle',
      status: 'attention',
      waitingOn: 1,
      ownerAsk: { id: 'q1', ticket: 'ORCA-1783', question: 'Ship?' }
    } as Partial<TeamLeadCard>)
    expect(leadHomeStatusOf(asking, null)).toEqual({ text: 'Waiting on 1 agent' })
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
      text: 'Launches paused'
    })
    expect(leadHomeStatusOf(lead({ unproven: true }), null)).toEqual({
      text: 'Not seen running'
    })
  })
})
