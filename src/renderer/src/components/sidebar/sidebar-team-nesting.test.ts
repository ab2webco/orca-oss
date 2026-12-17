import { describe, expect, it } from 'vitest'
import { withoutNestedTeamMembers } from './sidebar-team-nesting'

const wt = (id: string): { id: string } => ({ id })
const team = {
  lead: { worktreeId: 'wt-lead' },
  members: [{ worktreeId: 'wt-merlin' }, { worktreeId: null }, { worktreeId: 'wt-remote' }]
}

describe('withoutNestedTeamMembers', () => {
  it("leaves out the open team's member workspaces while the lead's card is listed", () => {
    const list = [wt('wt-lead'), wt('wt-merlin'), wt('wt-solo'), wt('wt-remote')]
    expect(withoutNestedTeamMembers(list, team).map((one) => one.id)).toEqual([
      'wt-lead',
      'wt-solo'
    ])
  })

  // Why: with its lead filtered out, a member's own card is its only place in the list.
  it("keeps every member's card when the lead's card is not listed, or no team is open", () => {
    const list = [wt('wt-merlin'), wt('wt-solo')]
    expect(withoutNestedTeamMembers(list, team)).toBe(list)
    expect(withoutNestedTeamMembers([wt('wt-lead'), wt('wt-merlin')], null)).toHaveLength(2)
  })

  it('never leaves out the lead, even when a member shares its workspace', () => {
    const shared = { lead: { worktreeId: 'wt-lead' }, members: [{ worktreeId: 'wt-lead' }] }
    expect(withoutNestedTeamMembers([wt('wt-lead')], shared).map((one) => one.id)).toEqual([
      'wt-lead'
    ])
  })
})
