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
      workspacesTeamBlockPart({ crowned: true, projectLead: { kind: 'none' }, leadHostId: 'local' })
    ).toBe('team')
  })

  it('draws the team from the registry while the crowns are unread, as after a restart', () => {
    expect(
      workspacesTeamBlockPart({ crowned: false, projectLead: leadOn('local'), leadHostId: 'local' })
    ).toBe('team')
  })

  it('leaves a lead on another host to the no-lead form, which names it', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: leadOn('runtime:env-mini'),
        leadHostId: 'local'
      })
    ).toBe('none')
  })

  it('reads, not the no-lead form, while the lead registry has not answered', () => {
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'checking' },
        leadHostId: 'local'
      })
    ).toBe('checking')
    expect(
      workspacesTeamBlockPart({
        crowned: false,
        projectLead: { kind: 'none' },
        leadHostId: 'local'
      })
    ).toBe('none')
  })
})
