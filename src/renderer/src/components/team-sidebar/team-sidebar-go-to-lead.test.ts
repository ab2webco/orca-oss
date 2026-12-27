import { describe, expect, it } from 'vitest'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { goToLeadTarget } from './team-sidebar-go-to-lead'

const row = (key: string, over: Partial<TeamSidebarLeadRow> = {}): TeamSidebarLeadRow => ({
  key,
  hostId: 'local',
  handle: key,
  paneKey: `pane-${key}`,
  worktreeId: null,
  label: key,
  projectName: key,
  hostLabel: null,
  since: null,
  unproven: false,
  current: false,
  team: null,
  offline: false,
  ...over
})

const none = () => false

describe('goToLeadTarget', () => {
  it("goes first to the open project's lead", () => {
    const rows = [row('a', { since: 5 }), row('b', { current: true }), row('c')]
    expect(goToLeadTarget(rows, null, none)?.key).toBe('b')
  })

  it('with none open, goes to the lead that needs the owner', () => {
    const rows = [row('a', { since: 9 }), row('b'), row('c')]
    expect(goToLeadTarget(rows, null, (one) => one.key === 'c')?.key).toBe('c')
  })

  it('else goes to the lead started most recently', () => {
    const rows = [row('a', { since: 1 }), row('b', { since: 7 }), row('c', { since: null })]
    expect(goToLeadTarget(rows, null, none)?.key).toBe('b')
  })

  it('pressed again on a lead, goes to the next one in the Leads order and wraps around', () => {
    const rows = [row('a', { current: true }), row('b'), row('c')]
    expect(goToLeadTarget(rows, 'pane-a', none)?.key).toBe('b')
    expect(goToLeadTarget(rows, 'pane-c', none)?.key).toBe('a')
  })

  it('finds no lead when no host runs one', () => {
    expect(goToLeadTarget([], null, none)).toBeNull()
  })
})
