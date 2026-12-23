import { describe, expect, it } from 'vitest'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { teamsHomeTeamLine } from './teams-home-text'

const row = (team: TeamSidebarLeadRow['team']): TeamSidebarLeadRow =>
  ({ key: 'k', projectName: 'cineco', team }) as TeamSidebarLeadRow

describe('a team’s size line (ORCA-1783)', () => {
  it('says how many members a team runs, and only the counts that are not zero', () => {
    expect(teamsHomeTeamLine(row({ members: 3, working: 2, waiting: 1 }))).toBe(
      '3 members, 2 working, 1 waiting'
    )
    expect(teamsHomeTeamLine(row({ members: 1, working: 0, waiting: 0 }))).toBe('1 member')
  })

  it('says nothing for a host that does not count its members', () => {
    expect(teamsHomeTeamLine(row(null))).toBeNull()
  })
})
