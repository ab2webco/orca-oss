import { describe, expect, it } from 'vitest'
import { teamProjectLeadOf } from './team-project-lead'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

const row = (projectName: string, hostLabel: string | null): TeamSidebarLeadRow => ({
  key: `${hostLabel ?? 'local'}:term_1`,
  hostId: hostLabel ? `runtime:${hostLabel}` : 'local',
  handle: 'term_1',
  paneKey: 'tab-1:1',
  worktreeId: 'wt-1',
  label: 'Mochi',
  projectName,
  hostLabel,
  since: null,
  unproven: false,
  current: false,
  team: null
})

describe('teamProjectLeadOf', () => {
  it('finds the project lead on a paired host, so no second one is offered', () => {
    const lead = row('orca-oss', 'mac-mini')
    expect(
      teamProjectLeadOf({
        rows: [row('cineco', null), lead],
        projectName: 'orca-oss',
        reads: [{ hostLabel: 'mac-mini', state: 'ok' }]
      })
    ).toEqual({ kind: 'lead', lead })
  })

  it('a lead it can see wins over a host that did not answer', () => {
    const lead = row('orca-oss', null)
    expect(
      teamProjectLeadOf({
        rows: [lead],
        projectName: 'orca-oss',
        reads: [{ hostLabel: 'imac', state: 'failed' }]
      }).kind
    ).toBe('lead')
  })

  it('a host that did not answer is not read as running no lead', () => {
    expect(
      teamProjectLeadOf({
        rows: [row('cineco', null)],
        projectName: 'orca-oss',
        reads: [
          { hostLabel: 'This Mac', state: 'ok' },
          { hostLabel: 'mac-mini', state: 'failed' },
          { hostLabel: 'imac', state: 'pending' }
        ]
      })
    ).toEqual({ kind: 'unread', hosts: ['mac-mini'] })
  })

  it('waits while a host has not answered yet', () => {
    expect(
      teamProjectLeadOf({
        rows: [],
        projectName: 'orca-oss',
        reads: [{ hostLabel: 'mac-mini', state: 'pending' }]
      })
    ).toEqual({ kind: 'checking' })
  })

  it('offers Start only once every host answered with no lead for the project', () => {
    expect(
      teamProjectLeadOf({
        rows: [row('cineco', 'mac-mini')],
        projectName: 'orca-oss',
        reads: [
          { hostLabel: 'This Mac', state: 'ok' },
          { hostLabel: 'mac-mini', state: 'ok' }
        ]
      })
    ).toEqual({ kind: 'none' })
    expect(teamProjectLeadOf({ rows: [], projectName: null, reads: [] })).toEqual({ kind: 'none' })
  })
})
