import { describe, expect, it } from 'vitest'
import {
  isLeadWorkspaceListed,
  teamSidebarLeadName,
  teamSidebarLeadSources,
  teamSidebarLeads,
  teamSidebarLeadStatus,
  workspacesLeadRows,
  type TeamSidebarLeadRow
} from './team-sidebar-leads'

const listing = (handle: string, project: string, extra: Record<string, unknown> = {}) => ({
  handle,
  project,
  label: '',
  since: '2026-12-09T10:00:00.000Z',
  paneKey: `tab-${handle}:leaf`,
  worktreeId: `wt-${handle}`,
  ...extra
})

const names: Record<string, string> = {
  'wt-a': 'orca-oss',
  'wt-b': 'cineco',
  'wt-c': 'cineco'
}
const projectOf = (worktreeId: string): string | null => names[worktreeId] ?? null

describe('teamSidebarLeads', () => {
  it('lists one lead per project, the open project first, then by name', () => {
    const rows = teamSidebarLeads(
      [
        { hostId: 'local', hostLabel: 'This computer', local: true, leads: [listing('a', 'p1')] },
        {
          hostId: 'runtime:m1',
          hostLabel: 'm1',
          local: false,
          leads: [listing('b', 'p2', { label: 'Alfred' })]
        }
      ],
      projectOf,
      'cineco'
    )
    expect(rows.map((row) => [row.projectName, row.label, row.hostLabel, row.current])).toEqual([
      ['cineco', 'Alfred', 'm1', true],
      ['orca-oss', null, null, false]
    ])
    expect(rows[0]?.since).toBe(Date.parse('2026-12-09T10:00:00.000Z'))
  })

  it('names a lead whose worktree is not loaded by its registered project', () => {
    const rows = teamSidebarLeads(
      [
        {
          hostId: 'local',
          hostLabel: 'This computer',
          local: true,
          leads: [listing('z', 'stray', { worktreeId: undefined })]
        }
      ],
      projectOf,
      null
    )
    expect(rows[0]).toMatchObject({ projectName: 'stray', worktreeId: null, current: false })
  })

  it('keeps an unproven lead and an unparseable start as unknown, never a guess', () => {
    const rows = teamSidebarLeads(
      [
        {
          hostId: 'runtime:imac',
          hostLabel: 'imac',
          local: false,
          leads: [listing('c', 'p3', { unproven: true, since: 'not a date' })]
        }
      ],
      projectOf,
      null
    )
    expect(rows[0]).toMatchObject({ unproven: true, since: null, hostLabel: 'imac' })
  })
})

describe('teamSidebarLeadStatus', () => {
  it('trusts the open team first, then the pane state, and shows nothing it did not read', () => {
    expect(teamSidebarLeadStatus({ unproven: false }, 'working', 'attention')).toBe('attention')
    expect(teamSidebarLeadStatus({ unproven: false }, 'working', null)).toBe('working')
    expect(teamSidebarLeadStatus({ unproven: false }, 'blocked', null)).toBe('attention')
    expect(teamSidebarLeadStatus({ unproven: false }, 'waiting', null)).toBe('attention')
    expect(teamSidebarLeadStatus({ unproven: false }, 'done', null)).toBe('idle')
    expect(teamSidebarLeadStatus({ unproven: false }, null, null)).toBeNull()
    expect(teamSidebarLeadStatus({ unproven: true }, 'working', null)).toBe('risk')
  })
})

// ORCA-1652: the open project's lead read "Alfred" in Leads (its registration) and "Lead" on its card.
describe('teamSidebarLeadName', () => {
  it("names the open project's lead as its card does, the others by their registration", () => {
    expect(teamSidebarLeadName({ current: true, label: 'Alfred' }, 'Lead')).toBe('Lead')
    expect(teamSidebarLeadName({ current: true, label: null }, 'Castle')).toBe('Castle')
    expect(teamSidebarLeadName({ current: false, label: 'Alfred' }, 'Lead')).toBe('Alfred')
    expect(teamSidebarLeadName({ current: true, label: 'Alfred' }, null)).toBe('Alfred')
    expect(teamSidebarLeadName({ current: false, label: null }, null)).toBeNull()
  })
})

// Why: the owner saw the open project's lead twice in Workspaces, in Leads and as its worktree's row.
describe('workspacesLeadRows', () => {
  const lead = (key: string, paneKey: string | null): TeamSidebarLeadRow => ({
    key,
    hostId: 'local',
    handle: key,
    paneKey,
    worktreeId: null,
    label: 'Alfred',
    projectName: key,
    hostLabel: null,
    since: null,
    unproven: false,
    current: false,
    team: null
  })

  it('leaves out the lead the workspace list already draws as its team row', () => {
    const open = lead('helpdesk', 'pane-lead')
    const other = lead('orca-oss', 'pane-other')
    const listed = { paneKey: 'pane-lead', worktreeId: null, hostId: 'local' }
    expect(workspacesLeadRows([open, other], listed)).toEqual([other])
    expect(workspacesLeadRows([open], listed)).toEqual([])
  })

  it('keeps every lead while no team row draws one', () => {
    const rows = [lead('helpdesk', 'pane-lead'), lead('orca-oss', null)]
    expect(workspacesLeadRows(rows, null)).toEqual(rows)
  })

  // Why: a lead registered by its terminal carries no paneKey, and drew twice in the one list (ORCA-1783).
  it('leaves out the listed lead by its host and workspace when its registry row has no paneKey', () => {
    const open = { ...lead('helpdesk', null), worktreeId: 'wt-lead' }
    const paired = { ...lead('cineco', null), hostId: 'ssh:mini', worktreeId: 'wt-lead' }
    const listed = { paneKey: 'pane-lead', worktreeId: 'wt-lead', hostId: 'local' }
    expect(workspacesLeadRows([open, paired], listed)).toEqual([paired])
  })
})

describe('teamSidebarLeadSources', () => {
  it("reads this computer's registry once for local and SSH hosts, and each paired host once", () => {
    expect(
      teamSidebarLeadSources([
        'ssh:a',
        'local',
        'runtime:m1',
        'ssh:b',
        'runtime:m1',
        'runtime:imac'
      ])
    ).toEqual(['local', 'runtime:imac', 'runtime:m1'])
  })
})

describe('isLeadWorkspaceListed', () => {
  const row = { worktreeId: 'wt-cineco', hostId: 'local' }

  it('counts a lead as drawn only when the list draws its workspace from the same registry', () => {
    expect(isLeadWorkspaceListed(row, new Map([['wt-cineco', new Set(['local'])]]))).toBe(true)
    expect(isLeadWorkspaceListed(row, new Map([['wt-cineco', new Set(['runtime:m1'])]]))).toBe(
      false
    )
  })

  // Why: a folded project or a filter hides the card, and the lead must stay in Other leads (ORCA-1783).
  it('keeps a lead whose workspace the list does not draw, or a list that is not mounted', () => {
    expect(isLeadWorkspaceListed(row, new Map())).toBe(false)
    expect(isLeadWorkspaceListed(row, null)).toBe(false)
    expect(isLeadWorkspaceListed({ worktreeId: null, hostId: 'local' }, new Map())).toBe(false)
  })
})
