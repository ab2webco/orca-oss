import { describe, expect, it } from 'vitest'
import {
  teamSidebarLeadActiveSince,
  teamSidebarLeadName,
  teamSidebarLeadRowsListed,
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
    team: null,
    offline: false
  })

  it('leaves out the lead the workspace list already draws as its team row', () => {
    const open = lead('helpdesk', 'pane-lead')
    const other = lead('orca-oss', 'pane-other')
    expect(workspacesLeadRows([open, other], 'pane-lead')).toEqual([other])
    expect(workspacesLeadRows([open], 'pane-lead')).toEqual([])
  })

  // ORCA-1783: a web client's team names its lead's pane by its surface tab, the leads list by the host's.
  it('leaves out the drawn lead when the team names its pane the web way', () => {
    const leaf = '00000000-0000-4000-8000-000000000001'
    const open = lead('helpdesk', `tab-lead:${leaf}`)
    const other = lead('orca-oss', 'pane-other')
    expect(workspacesLeadRows([open, other], `web-terminal-tab-lead:${leaf}`)).toEqual([other])
  })

  it("lists the open project's other lead as a row of its own, not the open team's", () => {
    const open = { ...lead('helpdesk', 'pane-lead'), current: true }
    const second = { ...lead('helpdesk', 'pane-m1'), key: 'm1', current: true }
    expect(workspacesLeadRows([open, second], 'pane-lead')).toEqual([
      { ...second, current: false, secondLead: true }
    ])
  })

  it('keeps every lead while no team row draws one', () => {
    const rows = [lead('helpdesk', 'pane-lead'), lead('orca-oss', null)]
    expect(workspacesLeadRows(rows, null)).toEqual(rows)
  })
})

// Why: just after a project opened, its found lead read 'Project lead / The lead · This Mac' for 10 s.
describe('teamSidebarLeadRowsListed', () => {
  const lead = (key: string, current: boolean): TeamSidebarLeadRow => ({
    key,
    hostId: 'local',
    handle: key,
    paneKey: `pane-${key}`,
    worktreeId: null,
    label: null,
    projectName: key,
    hostLabel: null,
    since: null,
    unproven: false,
    current,
    team: null,
    offline: false
  })

  it("lists the open project's lead first as a team row while its team is not read yet", () => {
    const open = lead('api-pagos-demo', true)
    const others = [lead('cineco', false), lead('orca-oss', false)]
    expect(teamSidebarLeadRowsListed([others[0], open, others[1]], null)).toEqual([open, ...others])
  })

  it('lists only the other leads once the team block draws the open one', () => {
    const open = lead('api-pagos-demo', true)
    const other = lead('cineco', false)
    expect(teamSidebarLeadRowsListed([open, other], open.paneKey)).toEqual([other])
  })

  it("keeps a second lead of the open project on another host listed, beside the team block's", () => {
    const here = lead('api-pagos-demo', true)
    const there = {
      ...lead('api-pagos-demo', true),
      key: 'm1',
      hostId: 'runtime:m1',
      paneKey: 'pane-m1'
    }
    const other = lead('cineco', false)
    // Why not current: only the lead its team block draws is the open team's (ORCA-1783 review).
    const second = (row: TeamSidebarLeadRow) => ({ ...row, current: false, secondLead: true })
    expect(teamSidebarLeadRowsListed([here, there, other], here.paneKey)).toEqual([
      second(there),
      other
    ])
    expect(teamSidebarLeadRowsListed([here, there, other], there.paneKey)).toEqual([
      second(here),
      other
    ])
    expect(teamSidebarLeadRowsListed([here, there, other], null)).toEqual([
      here,
      second(there),
      other
    ])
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

// ORCA-1783: another project's lead read "35 min", when it registered, while it ran a turn each minute.
describe('teamSidebarLeadActiveSince', () => {
  const hosts = (stateSince?: number) => [
    {
      hostId: 'runtime:m1',
      hostLabel: 'm1',
      local: false,
      leads: [listing('a', 'p1')],
      teams: [
        {
          handle: 'a',
          paneKey: 'tab-a:leaf',
          members: 2,
          working: 1,
          waiting: 0,
          ...(stateSince ? { stateSince } : {})
        }
      ]
    }
  ]

  it("is the lead's last state change, never when it registered", () => {
    const [row] = teamSidebarLeads(hosts(Date.parse('2026-12-09T10:34:00.000Z')), projectOf, null)
    expect(row?.since).toBe(Date.parse('2026-12-09T10:00:00.000Z'))
    expect(teamSidebarLeadActiveSince(row!, null)).toBe(Date.parse('2026-12-09T10:34:00.000Z'))
  })

  it("prefers its pane's state start seen here, and says nothing when no one knows it", () => {
    const [row] = teamSidebarLeads(hosts(5_000), projectOf, null)
    expect(teamSidebarLeadActiveSince(row!, 9_000)).toBe(9_000)
    const [older] = teamSidebarLeads(hosts(), projectOf, null)
    expect(teamSidebarLeadActiveSince(older!, null)).toBeNull()
  })
})
