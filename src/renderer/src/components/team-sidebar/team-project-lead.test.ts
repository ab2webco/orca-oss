import { describe, expect, it } from 'vitest'
import { teamProjectLeadBlocksStart, teamProjectLeadOf } from './team-project-lead'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

const row = (
  projectName: string,
  hostLabel: string | null,
  worktreeId: string | null = 'repo-other::/w'
): TeamSidebarLeadRow => ({
  key: `${hostLabel ?? 'local'}:term_1`,
  hostId: hostLabel ? `runtime:${hostLabel}` : 'local',
  handle: 'term_1',
  paneKey: 'tab-1:1',
  worktreeId,
  label: 'Mochi',
  projectName,
  hostLabel,
  since: null,
  unproven: false,
  current: false,
  team: null
})

const ORCA = { name: 'orca-oss', repoId: 'repo-orca', leadHostId: 'local' }

describe('teamProjectLeadOf', () => {
  it('finds the project lead on a paired host, so no second one is offered', () => {
    const lead = row('orca-oss', 'mac-mini')
    expect(
      teamProjectLeadOf({
        rows: [row('cineco', null), lead],
        project: ORCA,
        reads: [{ hostLabel: 'mac-mini', state: 'ok' }]
      })
    ).toEqual({ kind: 'lead', lead })
  })

  it('a lead it can see wins over a host that did not answer', () => {
    const lead = row('orca-oss', null, 'repo-orca::/w')
    expect(
      teamProjectLeadOf({
        rows: [lead],
        project: ORCA,
        reads: [{ hostLabel: 'imac', state: 'failed' }]
      }).kind
    ).toBe('lead')
  })

  it('a host that did not answer is unknown, not a lead, so Start stays and names it', () => {
    const projectLead = teamProjectLeadOf({
      rows: [row('cineco', null)],
      project: ORCA,
      reads: [
        { hostLabel: 'This Mac', state: 'ok' },
        { hostLabel: 'mac-mini', state: 'failed' }
      ]
    })
    expect(projectLead).toEqual({ kind: 'unread', hosts: ['mac-mini'] })
    expect(teamProjectLeadBlocksStart(projectLead)).toBe(false)
  })

  it('waits while a host has not answered yet', () => {
    const projectLead = teamProjectLeadOf({
      rows: [],
      project: ORCA,
      reads: [
        { hostLabel: 'mac-mini', state: 'pending' },
        { hostLabel: 'imac', state: 'failed' }
      ]
    })
    expect(projectLead).toEqual({ kind: 'checking' })
    expect(teamProjectLeadBlocksStart(projectLead)).toBe(true)
  })

  it('offers Start once every host answered with no lead for the project', () => {
    const projectLead = teamProjectLeadOf({
      rows: [row('cineco', 'mac-mini')],
      project: ORCA,
      reads: [
        { hostLabel: 'This Mac', state: 'ok' },
        { hostLabel: 'mac-mini', state: 'ok' }
      ]
    })
    expect(projectLead).toEqual({ kind: 'none' })
    expect(teamProjectLeadBlocksStart(projectLead)).toBe(false)
    expect(teamProjectLeadOf({ rows: [], project: null, reads: [] })).toEqual({ kind: 'none' })
  })

  it('on the registry that holds the project, a clone with the same folder name is another project', () => {
    const clone = row('orca-oss', null, 'repo-fork::/Users/me/fork/orca-oss')
    expect(teamProjectLeadOf({ rows: [clone], project: ORCA, reads: [] })).toEqual({
      kind: 'none'
    })
    const lead = row('orca-oss', null, 'repo-orca::/Users/me/orca-oss')
    expect(teamProjectLeadOf({ rows: [clone, lead], project: ORCA, reads: [] })).toEqual({
      kind: 'lead',
      lead
    })
  })

  // Why the same repo id: this window keeps a paired host's repo and worktree ids as the host spells them.
  it('matches by repo id on a paired host that holds the project', () => {
    const onMini = { name: 'orca-oss', repoId: 'repo-mini', leadHostId: 'runtime:mac-mini' }
    const lead = row('orca-oss', 'mac-mini', 'repo-mini::/Users/ci/orca-oss')
    const clone = row('orca-oss', 'mac-mini', 'repo-fork::/Users/ci/fork/orca-oss')
    expect(teamProjectLeadOf({ rows: [clone], project: onMini, reads: [] })).toEqual({
      kind: 'none'
    })
    expect(teamProjectLeadOf({ rows: [clone, lead], project: onMini, reads: [] })).toEqual({
      kind: 'lead',
      lead
    })
  })

  it('a lead the registry holds blocks Start', () => {
    expect(teamProjectLeadBlocksStart({ kind: 'lead', lead: row('orca-oss', null) })).toBe(true)
  })
})
