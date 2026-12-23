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
    expect(withoutNestedTeamMembers(list, team, null).map((one) => one.id)).toEqual([
      'wt-lead',
      'wt-solo'
    ])
  })

  // Why: with its lead filtered out, a member's own card is its only place in the list.
  it("keeps every member's card when the lead's card is not listed, or no team is open", () => {
    const list = [wt('wt-merlin'), wt('wt-solo')]
    expect(withoutNestedTeamMembers(list, team, null)).toBe(list)
    expect(withoutNestedTeamMembers([wt('wt-lead'), wt('wt-merlin')], null, null)).toHaveLength(2)
  })

  // Why: a collapsed group lists its cards but draws none, so the lead's card nests nobody there.
  it("keeps a member's card while its lead's card sits in a collapsed group", () => {
    const list = [wt('wt-lead'), wt('wt-merlin')]
    const drawn = new Map([['wt-merlin', new Set(['local'])]])
    expect(withoutNestedTeamMembers(list, team, drawn)).toBe(list)
    const leadDrawn = new Map([['wt-lead', new Set(['local'])]])
    expect(withoutNestedTeamMembers(list, team, leadDrawn).map((one) => one.id)).toEqual([
      'wt-lead'
    ])
  })

  it('never leaves out the lead, even when a member shares its workspace', () => {
    const shared = { lead: { worktreeId: 'wt-lead' }, members: [{ worktreeId: 'wt-lead' }] }
    expect(withoutNestedTeamMembers([wt('wt-lead')], shared, null).map((one) => one.id)).toEqual([
      'wt-lead'
    ])
  })
})
