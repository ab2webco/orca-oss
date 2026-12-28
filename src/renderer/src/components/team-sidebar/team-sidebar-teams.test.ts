import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS,
  normalizeTeamSidebarProjectPrefs
} from '../../../../shared/team-sidebar-project-prefs'
import {
  teamSidebarOtherLeadState,
  teamSidebarTeamCountsText,
  teamSidebarTeamOpen,
  withTeamSidebarTeamOpen
} from './team-sidebar-teams'

// ORCA-1783: every lead in the Team list is a team that opens and closes on its own.
describe('teamSidebarTeamOpen', () => {
  it("starts with the open project's team open and the others closed", () => {
    const prefs = DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS
    expect(teamSidebarTeamOpen(prefs, ['orca-oss'], true)).toBe(true)
    expect(teamSidebarTeamOpen(prefs, ['cineco'], false)).toBe(false)
  })

  it('keeps each choice on its own, several open at once, the open project closed too', () => {
    let prefs = withTeamSidebarTeamOpen(DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS, 'cineco', true)
    prefs = withTeamSidebarTeamOpen(prefs, 'tambora', true)
    prefs = withTeamSidebarTeamOpen(prefs, 'orca-oss', false)
    expect(teamSidebarTeamOpen(prefs, ['cineco'], false)).toBe(true)
    expect(teamSidebarTeamOpen(prefs, ['tambora'], false)).toBe(true)
    expect(teamSidebarTeamOpen(prefs, ['orca-oss'], true)).toBe(false)
    prefs = withTeamSidebarTeamOpen(prefs, 'cineco', false)
    expect(teamSidebarTeamOpen(prefs, ['cineco'], false)).toBe(false)
    expect(teamSidebarTeamOpen(prefs, ['tambora'], false)).toBe(true)
  })

  it('survives a reload: the saved choice reads back as it was written', () => {
    const prefs = withTeamSidebarTeamOpen(
      withTeamSidebarTeamOpen(DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS, 'cineco', true),
      'orca-oss',
      false
    )
    const read = normalizeTeamSidebarProjectPrefs(JSON.parse(JSON.stringify(prefs)))!
    expect(teamSidebarTeamOpen(read, ['cineco'], false)).toBe(true)
    expect(teamSidebarTeamOpen(read, ['orca-oss'], true)).toBe(false)
    expect(normalizeTeamSidebarProjectPrefs({ teamsOpen: [7, '', 'a', 'a'] })?.teamsOpen).toEqual([
      'a'
    ])
  })
})

// Why: an older host's strict prefs schema drops the whole value for a field it does not know.
describe('withTeamSidebarTeamOpen', () => {
  it('writes no empty list of open or closed teams', () => {
    const opened = withTeamSidebarTeamOpen(DEFAULT_TEAM_SIDEBAR_PROJECT_PREFS, 'cineco', true)
    expect(opened.teamsOpen).toEqual(['cineco'])
    expect(opened).not.toHaveProperty('teamsClosed')
    const closed = withTeamSidebarTeamOpen(opened, 'cineco', false)
    expect(closed.teamsClosed).toEqual(['cineco'])
    expect(closed).not.toHaveProperty('teamsOpen')
  })
})

describe('teamSidebarOtherLeadState', () => {
  const row = (team: { working: number; waiting: number } | null, unproven = false) => ({
    unproven,
    team: team ? { members: team.working + team.waiting, ...team } : null
  })

  it("words another lead's state as the open lead's", () => {
    expect(teamSidebarOtherLeadState(row({ working: 3, waiting: 0 }), 'done', 'idle')).toBe(
      'Waiting on 3 agents'
    )
    expect(teamSidebarOtherLeadState(row({ working: 0, waiting: 0 }), 'done', 'idle')).toBe('Ready')
    expect(teamSidebarOtherLeadState(row(null), 'working', 'working')).toBe('Working')
    expect(teamSidebarOtherLeadState(row(null), 'waiting', 'attention')).toBe('Waiting for you')
  })

  // ORCA-1783: a member waiting for the person is on the needs-you badge, not one the lead waits on.
  it('waits on the working members alone, as its working badge counts them', () => {
    expect(teamSidebarOtherLeadState(row({ working: 1, waiting: 1 }), 'done', 'idle')).toBe(
      'Waiting on 1 agent'
    )
  })

  it('says nothing it did not read, and that an unproven lead is not seen running', () => {
    expect(teamSidebarOtherLeadState(row(null), null, null)).toBeNull()
    expect(teamSidebarOtherLeadState(row(null, true), null, 'risk')).toBe('Not shown running')
  })
})

describe('teamSidebarTeamCountsText', () => {
  it('names who works and who needs the person, or nothing', () => {
    expect(teamSidebarTeamCountsText({ working: 2, needsYou: 1 })).toBe('2 working · 1 needs you')
    expect(teamSidebarTeamCountsText({ working: 0, needsYou: 0 })).toBeNull()
  })
})
