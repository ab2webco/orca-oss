import { describe, expect, it } from 'vitest'
import type { TeamPanelModel, TeamPrRow } from '../../../../shared/team-panel-model-types'
import { teamThreadPeopleOf } from './team-thread-people'

const row = (memberKey: string | null, label: string): TeamPrRow => ({
  label,
  number: Number(label.slice(1)),
  title: `PR ${label}`,
  url: `https://github.com/o/r/pull/${label.slice(1)}`,
  status: 'working',
  reason: 'inReview',
  memberKey
})

const model = (rows: TeamPrRow[]): TeamPanelModel =>
  ({
    kind: 'team',
    lead: { characterKey: 'owl', name: 'Alfred', isNameDefault: false },
    members: [
      {
        paneKey: 'p12',
        characterKey: 'fox',
        name: 'Sabio',
        ticket: { identifier: 'ORCA-12', title: null, url: null, statusGroup: null }
      },
      { paneKey: 'p14', characterKey: null, name: 'Merlin', ticket: null }
    ],
    prs: { kind: 'ready', value: { rows, total: rows.length, listUrl: null, listAction: null } }
  }) as unknown as TeamPanelModel

describe('teamThreadPeopleOf', () => {
  it("gives each ticket its member's face and its PR, matched by the member's pane like the PRs tab", () => {
    const people = teamThreadPeopleOf(model([row('p12', '#41'), row(null, '#7'), row('p14', '#9')]))

    expect(people.lead).toMatchObject({ role: 'lead', characterKey: 'owl', name: 'Alfred' })
    expect(people.byTicket.get('ORCA-12')).toMatchObject({ key: 'p12', characterKey: 'fox' })
    expect([...(people.prByTicket ?? new Map())].map(([ticket, pr]) => [ticket, pr.label])).toEqual(
      [['ORCA-12', '#41']]
    )
  })

  it('has no PR to show while the PRs section is not read', () => {
    const unread = { ...model([]), prs: { kind: 'loading' } } as unknown as TeamPanelModel

    expect(teamThreadPeopleOf(unread).prByTicket?.size).toBe(0)
  })
})
