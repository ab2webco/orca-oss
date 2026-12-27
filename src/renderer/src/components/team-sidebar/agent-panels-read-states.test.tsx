// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import AgentHomePanel from './AgentHomePanel'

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
