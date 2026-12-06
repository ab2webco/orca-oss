import { describe, expect, it } from 'vitest'
import { isPlainClaudeTab, teamLeadNoticeOf } from './team-lead-notice-state'
import type { NewTabTeamMenuState } from '../tab-bar/new-tab-team-menu-state'

const LEAD = {
  paneKey: 'tab-lead:11111111-1111-4111-8111-111111111111',
  terminalHandle: 'term_lead',
  worktreeId: 'wt-lead',
  host: { kind: 'local' }
} as const
const LIVE: NewTabTeamMenuState = {
  kind: 'lead-live',
  leadName: 'Alfred',
  lead: LEAD,
  todo: [],
  memberAgent: null
}

// ORCA-717: a plain Claude pane in a project with a team offers its lead, never a second team.
describe('teamLeadNoticeOf', () => {
  it('offers the live lead to any tab but its own', () => {
    expect(teamLeadNoticeOf('tab-plain', LIVE)).toEqual({ kind: 'go-to-lead', lead: LEAD })
    expect(teamLeadNoticeOf('tab-lead', LIVE)).toBeNull()
  })

  it('offers to reopen a kept lead, and nothing without a team or before the reads answer', () => {
    expect(teamLeadNoticeOf('tab-plain', { kind: 'lead-closed', accountId: 'acct-1' })).toEqual({
      kind: 'reopen',
      accountId: 'acct-1'
    })
    expect(teamLeadNoticeOf('tab-plain', { kind: 'no-team' })).toBeNull()
    expect(teamLeadNoticeOf('tab-plain', { kind: 'pending' })).toBeNull()
  })
})

describe('isPlainClaudeTab', () => {
  const claude = { agentType: 'claude' } as const

  it('is a tab running Claude that the person started', () => {
    expect(isPlainClaudeTab({}, [claude])).toBe(true)
    expect(isPlainClaudeTab({ launchAgent: 'claude' }, [{ agentType: 'codex' }, claude])).toBe(true)
  })

  it('is not an Agent Teams tab, a dispatched agent, another agent or a tab with no agent', () => {
    expect(isPlainClaudeTab({ launchAgent: 'claude-agent-teams' }, [claude])).toBe(false)
    expect(
      isPlainClaudeTab({}, [
        { ...claude, orchestration: { taskId: 't', dispatchId: 'd', parentPaneKey: 'tab-lead:1' } }
      ])
    ).toBe(false)
    expect(isPlainClaudeTab({}, [{ agentType: 'codex' }])).toBe(false)
    expect(isPlainClaudeTab({}, [])).toBe(false)
    expect(isPlainClaudeTab(undefined, [claude])).toBe(false)
  })
})
