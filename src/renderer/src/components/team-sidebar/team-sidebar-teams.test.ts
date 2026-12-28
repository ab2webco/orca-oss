import { describe, expect, it } from 'vitest'
import {
  teamSidebarOtherLeadState,
  teamSidebarTeamCountsText,
  teamSidebarTeamOpen,
  withTeamSidebarTeamOpen
} from './team-sidebar-teams'

const NONE = { open: [], closed: [] }

// ORCA-1783: every lead in the Team list is a team that opens and closes on its own.
describe('teamSidebarTeamOpen', () => {
  it("starts with the open project's team open and the others closed", () => {
    expect(teamSidebarTeamOpen(NONE, ['orca-oss'], true)).toBe(true)
    expect(teamSidebarTeamOpen(NONE, ['cineco'], false)).toBe(false)
  })

  it('keeps each choice on its own, several open at once, the open project closed too', () => {
    let choices = withTeamSidebarTeamOpen(NONE, 'cineco', true)
    choices = withTeamSidebarTeamOpen(choices, 'tambora', true)
    choices = withTeamSidebarTeamOpen(choices, 'orca-oss', false)
    expect(teamSidebarTeamOpen(choices, ['cineco'], false)).toBe(true)
    expect(teamSidebarTeamOpen(choices, ['tambora'], false)).toBe(true)
    expect(teamSidebarTeamOpen(choices, ['orca-oss'], true)).toBe(false)
    choices = withTeamSidebarTeamOpen(choices, 'cineco', false)
    expect(teamSidebarTeamOpen(choices, ['cineco'], false)).toBe(false)
    expect(teamSidebarTeamOpen(choices, ['tambora'], false)).toBe(true)
  })

  it("reads a lead's own choice before one kept by project name", () => {
    const choices = withTeamSidebarTeamOpen(
      withTeamSidebarTeamOpen(NONE, 'cineco', true),
      'lead-2',
      false
    )
    expect(teamSidebarTeamOpen(choices, ['lead-2', 'cineco'], false)).toBe(false)
    expect(teamSidebarTeamOpen(choices, ['lead-1', 'cineco'], false)).toBe(true)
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
