import { describe, expect, it } from 'vitest'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { workspacesTeamBlockPart } from './workspaces-team-block-part'

const leadOn = (hostId: string) => ({
  kind: 'lead' as const,
  lead: { hostId } as TeamSidebarLeadRow
})

describe('workspacesTeamBlockPart', () => {
  it('draws the team once the crowns name a lead', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: true,
        projectLead: { kind: 'none' },
        leadHostId: 'local',
        ownRead: 'ok',
        sessionReady: true
      })
    ).toBe('team')
  })

  it('draws the team from the registry while the crowns are unread, as after a restart', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: leadOn('local'),
        leadHostId: 'local',
        ownRead: 'ok',
        sessionReady: true
      })
    ).toBe('team')
  })

  it('leaves a lead on another host to the no-lead form, which names it', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: leadOn('runtime:env-mini'),
        leadHostId: 'local',
        ownRead: 'ok',
        sessionReady: true
      })
    ).toBe('none')
  })

  it('reads, not the no-lead form, before the session is restored or the registry is listed', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'none' },
        leadHostId: null,
        ownRead: null,
        sessionReady: false
      })
    ).toBe('checking')
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'none' },
        leadHostId: 'local',
        ownRead: null,
        sessionReady: true
      })
    ).toBe('checking')
    // With no project open there is no lead to wait for.
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'none' },
        leadHostId: null,
        ownRead: null,
        sessionReady: true
      })
    ).toBe('none')
  })

  it("reads, not the no-lead form, while the project's own registry has not answered", () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'checking' },
        leadHostId: 'local',
        ownRead: 'pending',
        sessionReady: true
      })
    ).toBe('checking')
    // Another host's slow read leaves Start, the solo rows and the gear where they are.
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'checking' },
        leadHostId: 'local',
        ownRead: 'ok',
        sessionReady: true
      })
    ).toBe('none')
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'none' },
        leadHostId: 'local',
        ownRead: 'ok',
        sessionReady: true
      })
    ).toBe('none')
  })
})
