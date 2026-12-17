// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { agentStatusesFrom } from '@/store/slices/agent-statuses-by-pane-key'
import { useTeamSidebarLeadRowsStore } from '@/components/team-sidebar/use-team-sidebar-leads'
import type { TeamSidebarLeadRow } from '@/components/team-sidebar/team-sidebar-leads'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import { listedWorktreeSources } from './sidebar-listed-worktrees'
import { useWorkspaceLead, WorktreeCardLeadContent } from './worktree-card-lead-content'

const PAIRED = 'runtime:314f0257'
const SSH = 'ssh:mini'

function leadRow(patch: Partial<TeamSidebarLeadRow> = {}): TeamSidebarLeadRow {
  return {
    key: 'local:term-kale',
    hostId: 'local',
    handle: 'term-kale',
    paneKey: 'pane-kale',
    worktreeId: 'wt-cineco',
    label: 'Kale',
    projectName: 'cineco',
    hostLabel: null,
    since: Date.now() - 2 * 3_600_000,
    unproven: false,
    current: false,
    team: { members: 2, working: 1, waiting: 0 },
    ...patch
  }
}

function entry(patch: Partial<AgentStatusEntry>): AgentStatusEntry {
  return {
    state: 'working',
    prompt: '',
    paneKey: 'pane-kale',
    updatedAt: Date.now(),
    stateStartedAt: Date.now(),
    stateHistory: [],
    ...patch
  }
}

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ''
  useAppStore.setState({ agentStatusByPaneKey: agentStatusesFrom(null) })
  useTeamSidebarLeadRowsStore.setState({ rows: [] })
})

function render(row: TeamSidebarLeadRow): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(<WorktreeCardLeadContent row={row} />))
  return host
}

describe('useWorkspaceLead', () => {
  it('finds the lead registered in a workspace by its host and workspace', () => {
    const local = leadRow()
    const paired = leadRow({ key: `${PAIRED}:term-kale`, hostId: PAIRED })
    useTeamSidebarLeadRowsStore.setState({ rows: [local, paired] })
    expect(renderHook(() => useWorkspaceLead('wt-cineco', 'local')).result.current).toBe(local)
    expect(renderHook(() => useWorkspaceLead('wt-cineco', PAIRED)).result.current).toBe(paired)
    expect(renderHook(() => useWorkspaceLead('wt-other', 'local')).result.current).toBeNull()
  })

  // Why: an SSH host's lead registers in this computer's registry (ORCA-1746).
  it("reads an SSH workspace's lead from this computer's registry", () => {
    const local = leadRow()
    useTeamSidebarLeadRowsStore.setState({ rows: [local] })
    expect(renderHook(() => useWorkspaceLead('wt-cineco', SSH)).result.current).toBe(local)
  })
})

describe('WorktreeCardLeadContent', () => {
  it("draws the lead's name, its role and its team, marked by its pane's state", () => {
    useAppStore.setState({
      agentStatusByPaneKey: agentStatusesFrom({ 'pane-kale': entry({ state: 'waiting' }) })
    })
    const host = render(leadRow())
    const row = host.querySelector('[data-worktree-card-lead]')!
    expect(row.querySelector('b')!.textContent).toBe('Kale')
    expect(row.querySelector('[data-team-sidebar-lead-role]')!.textContent).toBe('Lead')
    expect(row.textContent).toContain('2 members')
    expect(row.querySelector('[data-status-glyph="question"]')).not.toBeNull()
  })

  it('says how long the lead has been silent, in the warning tone, once it goes quiet', () => {
    useAppStore.setState({
      agentStatusByPaneKey: agentStatusesFrom({
        'pane-kale': entry({ updatedAt: Date.now() - 50 * 60_000 })
      })
    })
    const age = render(leadRow()).querySelector('[data-team-sidebar-lead-age]')!
    expect(age.textContent).toBe('No news · 50 min')
    expect(age.hasAttribute('data-no-news')).toBe(true)
    expect(age.className).toContain('text-status-warning')
  })
})

describe('listedWorktreeSources', () => {
  it('keeps every host a listed worktree id lives on, by the registry its lead uses', () => {
    const repo = (id: string, executionHostId: string) =>
      ({
        id,
        path: `/${id}`,
        displayName: id,
        badgeColor: '#000',
        addedAt: 1,
        executionHostId
      }) as never
    const worktree = (id: string, repoId: string) => ({ id, repoId, path: `/${id}` }) as never
    const sources = listedWorktreeSources(['wt-a', 'wt-b'], {
      repos: [repo('r-local', 'local'), repo('r-paired', PAIRED), repo('r-ssh', SSH)],
      worktreesByRepo: {
        'r-local': [worktree('wt-a', 'r-local'), worktree('wt-hidden', 'r-local')],
        'r-paired': [worktree('wt-a', 'r-paired')],
        'r-ssh': [worktree('wt-b', 'r-ssh')]
      }
    })
    expect([...(sources.get('wt-a') ?? [])].sort()).toEqual(['local', PAIRED].sort())
    expect([...(sources.get('wt-b') ?? [])]).toEqual(['local'])
    expect(sources.has('wt-hidden')).toBe(false)
  })
})
