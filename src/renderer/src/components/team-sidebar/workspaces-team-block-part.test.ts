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
        ownRead: 'ok'
      })
    ).toBe('team')
  })

  it('draws the team from the registry while the crowns are unread, as after a restart', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: leadOn('local'),
        leadHostId: 'local',
        ownRead: 'ok'
      })
    ).toBe('team')
  })

  it('leaves a lead on another host to the no-lead form, which names it', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: leadOn('runtime:env-mini'),
        leadHostId: 'local',
        ownRead: 'ok'
      })
    ).toBe('none')
  })

  it("reads, not the no-lead form, while the project's own registry has not answered", () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'checking' },
        leadHostId: 'local',
        ownRead: 'pending'
      })
    ).toBe('checking')
    // Another host's slow read leaves Start, the solo rows and the gear where they are.
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'checking' },
        leadHostId: 'local',
        ownRead: 'ok'
      })
    ).toBe('none')
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'none' },
        leadHostId: 'local',
        ownRead: 'ok'
      })
    ).toBe('none')
  })
})
