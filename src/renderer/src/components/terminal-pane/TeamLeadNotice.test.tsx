// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewTabTeamMenu } from '../tab-bar/use-new-tab-team-menu'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'
import { putAgentStatus } from '../../store/slices/agent-status-test-writes'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))

type FakeTab = { id: string; title: string; customTitle: string | null; launchAgent?: string }
type FakeState = {
  tabsByWorktree: Record<string, FakeTab[]>
  agentStatusByPaneKey: ReadonlyMap<
    string,
    { paneKey: string; agentType: string; orchestration?: object }
  >
  getKnownWorktreeById: (id: string) => { repoId: string; displayName: string } | undefined
}
const WORKTREES: Record<string, { repoId: string; displayName: string }> = {
  'wt-1': { repoId: 'repo-orca', displayName: 'orca-717' },
  'wt-lead': { repoId: 'repo-orca', displayName: 'main' },
  'wt-other': { repoId: 'repo-other', displayName: 'other' }
}
let state: FakeState
vi.mock('@/store', () => ({
  useAppStore: (selector: (s: FakeState) => unknown) => selector(state)
}))

let menu: NewTabTeamMenu
const menuReads = vi.fn()
vi.mock('../tab-bar/use-new-tab-team-menu', () => ({
  useNewTabTeamMenu: (worktreeId: string) => {
    menuReads(worktreeId)
    return menu
  }
}))
const openTeamSession = vi.fn()
const reopenTeamLead = vi.fn()
vi.mock('@/components/team-panel/team-session-open', () => ({
  openTeamSession: (...args: unknown[]) => openTeamSession(...args)
}))
vi.mock('../tab-bar/new-tab-lead-reopen', () => ({
  reopenTeamLead: (...args: unknown[]) => reopenTeamLead(...args)
}))
vi.mock('@/components/team-panel/use-team-lead-prompt', () => ({ useTeamLeadPrompt: () => null }))
vi.mock('@/lib/launch-agent-in-new-tab', () => ({ launchAgentInNewTab: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const { TeamLeadNotice } = await import('./TeamLeadNotice')
const { resetTeamLeadNoticeDismissalsForTests } = await import('./team-lead-notice-dismissals')

const LEAD = {
  paneKey: 'tab-lead:11111111-1111-4111-8111-111111111111',
  terminalHandle: 'term_lead',
  worktreeId: 'wt-lead',
  host: { kind: 'local' }
} as const
const LIVE: NewTabTeamMenu = {
  state: { kind: 'lead-live', leadName: 'Alfred', lead: LEAD, todo: [], memberAgent: null },
  projectName: 'orca-oss',
  target: { kind: 'local' }
}
const CLOSED: NewTabTeamMenu = { ...LIVE, state: { kind: 'lead-closed', accountId: null } }

function stateWith(
  tab: Partial<FakeTab>,
  entry: Partial<NonNullable<ReturnType<FakeState['agentStatusByPaneKey']['get']>>>
) {
  return {
    tabsByWorktree: {
      'wt-1': [{ id: 'tab-1', title: 'claude', customTitle: null, ...tab }],
      'wt-other': [{ id: 'tab-9', title: 'claude', customTitle: null }],
      'wt-lead': [{ id: 'tab-lead', title: '✳ Lead of orca', customTitle: null }]
    },
    agentStatusByPaneKey: agentStatusesFrom({
      'tab-1:22222222-2222-4222-8222-222222222222': {
        paneKey: 'tab-1:22222222-2222-4222-8222-222222222222',
        agentType: 'claude',
        ...entry
      },
      'tab-9:33333333-3333-4333-8333-333333333333': {
        paneKey: 'tab-9:33333333-3333-4333-8333-333333333333',
        agentType: 'claude'
      }
    }),
    getKnownWorktreeById: (id: string) => WORKTREES[id]
  }
}

const show = (tabId = 'tab-1', worktreeId = 'wt-1', isWorktreeActive = true) =>
  render(
    <TeamLeadNotice tabId={tabId} worktreeId={worktreeId} isWorktreeActive={isWorktreeActive} />
  )
const notice = () => document.querySelector('[data-team-lead-notice]')

beforeEach(() => {
  state = stateWith({}, {})
  menu = LIVE
  resetTeamLeadNoticeDismissalsForTests()
  for (const mock of [menuReads, openTeamSession, reopenTeamLead]) {
    mock.mockReset()
  }
})
afterEach(cleanup)

// ORCA-717: Claude started by hand in a project with a team points at the team, not a second one.
describe('TeamLeadNotice', () => {
  it("names the live lead's tab and worktree and goes to it", () => {
    show()

    expect(notice()?.textContent).toContain(
      'orca-oss has a team. Its lead is in tab “Lead of orca” of main.'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Go to lead' }))
    expect(openTeamSession).toHaveBeenCalledWith(LEAD, 'Alfred')
  })

  it('reopens a kept lead through the host, then hides for the project', async () => {
    menu = CLOSED
    reopenTeamLead.mockResolvedValue({ kind: 'lead', handle: 'term_r' })
    show()

    expect(notice()?.textContent).toContain('Its lead is closed, and Orca kept its conversation.')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reopen team' }))
    })
    expect(reopenTeamLead).toHaveBeenCalledWith(
      { kind: 'local' },
      { worktreeId: 'wt-1', project: 'orca-oss' }
    )
    expect(notice()).toBeNull()
  })

  it('stays when the reopen fails', async () => {
    menu = CLOSED
    reopenTeamLead.mockResolvedValue({ kind: 'nothing-kept' })
    show()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reopen team' }))
    })
    expect(notice()).not.toBeNull()
  })

  it('remembers a dismissal for its project only, and reads no lead for it again', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(notice()).toBeNull()
    cleanup()

    menuReads.mockReset()
    show()
    expect(notice()).toBeNull()
    expect(menuReads).not.toHaveBeenCalled()
    cleanup()

    show('tab-9', 'wt-other')
    expect(notice()).not.toBeNull()
  })

  it.each([
    ['an Agent Teams tab', stateWith({ launchAgent: 'claude-agent-teams' }, {})],
    ['a member a lead dispatched', stateWith({}, { orchestration: { taskId: 't' } })],
    ['another agent', stateWith({}, { agentType: 'codex' })]
  ])('shows nothing and reads no lead in %s', (_name, next) => {
    state = next
    show()

    expect(notice()).toBeNull()
    expect(menuReads).not.toHaveBeenCalled()
  })

  it("shows nothing in the lead's own tab, without a team, or outside the active worktree", () => {
    putAgentStatus(state, 'tab-lead:11111111-1111-4111-8111-111111111111', {
      paneKey: 'tab-lead:11111111-1111-4111-8111-111111111111',
      agentType: 'claude'
    })
    show('tab-lead', 'wt-lead')
    expect(notice()).toBeNull()
    cleanup()

    menu = { ...LIVE, state: { kind: 'no-team' } }
    show()
    expect(notice()).toBeNull()
    cleanup()

    menu = LIVE
    menuReads.mockReset()
    show('tab-1', 'wt-1', false)
    expect(notice()).toBeNull()
    expect(menuReads).not.toHaveBeenCalled()
  })
})
