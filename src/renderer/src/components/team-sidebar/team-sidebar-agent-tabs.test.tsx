// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TeamSidebarAgentTabs } from './team-sidebar-agent-tabs'

const activateWorktreeAgentTab = vi.fn()
let rows: { paneKey: string; state: string; rowSource?: string; tab: { id: string } }[] = []

vi.mock('@/components/sidebar/useWorktreeAgentRows', () => ({
  useWorktreeAgentRows: () => rows
}))
vi.mock('@/components/sidebar/worktree-agent-row-actions', () => ({
  activateWorktreeAgentTab: (...args: unknown[]) => activateWorktreeAgentTab(...args)
}))
vi.mock('@/components/sidebar/worktree-card-compact-agent-row', () => ({
  CompactAgentRow: ({
    agent,
    onActivate
  }: {
    agent: { paneKey: string; tab: { id: string } }
    onActivate: (tabId: string, paneKey: string) => void
  }) => (
    <button type="button" onClick={() => onActivate(agent.tab.id, agent.paneKey)}>
      {agent.paneKey}
    </button>
  )
}))

afterEach(cleanup)

describe('TeamSidebarAgentTabs', () => {
  rows = [
    { paneKey: 'a', state: 'working', tab: { id: 't-a' } },
    { paneKey: 'b', state: 'waiting', tab: { id: 't-b' } },
    { paneKey: 'c', state: 'done', tab: { id: 't-c' } },
    { paneKey: 'd', state: 'working', rowSource: 'subagent', tab: { id: 't-a' } }
  ]

  it('lists live tabs, or only working ones, never a subagent or a finished one', () => {
    const live = render(<TeamSidebarAgentTabs worktreeId="w" hostId="local" show="live" now={0} />)
    expect(live.getAllByRole('button').map((one) => one.textContent)).toEqual(['a', 'b'])
    cleanup()

    const working = render(
      <TeamSidebarAgentTabs worktreeId="w" hostId="local" show="working" now={0} />
    )
    expect(working.getAllByRole('button').map((one) => one.textContent)).toEqual(['a'])
  })

  it("draws none of the tabs it is told to hide, such as an offline host's lead's members", () => {
    const view = render(
      <TeamSidebarAgentTabs
        worktreeId="w"
        hostId="local"
        show="live"
        now={0}
        hide={new Set(['a'])}
      />
    )
    expect(view.getAllByRole('button').map((one) => one.textContent)).toEqual(['b'])
  })

  it("opens a tab on its workspace's host, and on this computer as before", () => {
    const remote = render(
      <TeamSidebarAgentTabs worktreeId="w" hostId="runtime:m1" show="live" now={0} />
    )
    fireEvent.click(remote.getByText('a'))
    expect(activateWorktreeAgentTab).toHaveBeenLastCalledWith('w', 't-a', 'a', 'runtime:m1')
    cleanup()

    const local = render(<TeamSidebarAgentTabs worktreeId="w" hostId="local" show="live" now={0} />)
    fireEvent.click(local.getByText('b'))
    expect(activateWorktreeAgentTab).toHaveBeenLastCalledWith('w', 't-b', 'b', undefined)
  })
})
