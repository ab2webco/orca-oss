// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import AgentHomePanel from './AgentHomePanel'
import AgentInboxPanel from './AgentInboxPanel'
import AgentPrsPanel from './AgentPrsPanel'

const CLARA = { kind: 'member' as const, paneKey: 'tab-clara:1', worktreeId: 'w-clara' }
let read: TeamSidebarAgentCard = { state: 'none' }

vi.mock('./use-team-sidebar-agent-card', () => ({ useTeamSidebarAgentCard: () => read }))
vi.mock('./team-sidebar-host-label', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTeamSidebarHostLabel: () => (hostId: string) =>
    hostId === 'local' ? 'This computer' : 'Studio'
}))

afterEach(cleanup)

describe("a live member's Home when this window does not hold its workspace", () => {
  it.each([
    ['local', 'This computer'],
    ['runtime:m1', 'Studio']
  ] as const)('on %s says where it works, never that it left the team', (hostId, host) => {
    read = { state: 'elsewhere', agent: CLARA, name: 'Clara', hostId }
    const { container } = render(<AgentHomePanel />)
    expect(container.querySelector('[data-agent-home-state="elsewhere"]')).not.toBeNull()
    expect(
      screen.getByText(
        `Clara works on ${host}, and this window does not hold its workspace, so its files and chats are not here.`
      )
    ).toBeTruthy()
    expect(screen.queryByText('This agent is no longer on the team.')).toBeNull()
  })

  it('a member that really left still reads gone', () => {
    read = { state: 'gone', agent: CLARA }
    render(<AgentHomePanel />)
    expect(screen.getByText('This agent is no longer on the team.')).toBeTruthy()
  })
})

describe("a selected agent's tabs when its team cannot be read", () => {
  it.each([
    ['Home', AgentHomePanel, 'data-agent-home-state'],
    ['Bandeja', AgentInboxPanel, 'data-team-inbox-state'],
    ['PRs', AgentPrsPanel, 'data-team-prs-state']
  ] as const)('%s says so, and Try again reads the team again', (_tab, Panel, stateAttr) => {
    const retry = vi.fn()
    read = { state: 'error', agent: CLARA, retry }
    const { container } = render(<Panel />)
    expect(container.querySelector(`[${stateAttr}="error"]`)).not.toBeNull()
    expect(screen.getByText('Could not read the team')).toBeTruthy()
    expect(screen.queryByText('Reading the team…')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Home', AgentHomePanel],
    ['Bandeja', AgentInboxPanel],
    ['PRs', AgentPrsPanel]
  ] as const)('%s offers no Try again when there is nothing to retry', (_tab, Panel) => {
    read = { state: 'error', agent: CLARA, retry: null }
    render(<Panel />)
    expect(screen.getByText('Could not read the team')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
