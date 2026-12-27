// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamLeadCard, TeamMemberCard } from '../../../../shared/team-panel-model-types'

vi.mock('@/store', () => ({
  useAppStore: (pick: (state: unknown) => unknown) =>
    pick({ getKnownWorktreeById: () => null, openTaskPage: () => {} })
}))
vi.mock('@/components/team-scene/team-scene-hit', () => ({
  TEAM_ROW_LIT_CLASS: '',
  useTeamSceneHoverRow: () => ({ lit: false, rowProps: {} })
}))
vi.mock('@/components/sidebar/sidebar-team-roster', () => ({ useSidebarTeamRowSince: () => null }))
vi.mock('@/hooks/useShortcutLabel', () => ({ useShortcutKeyComboDetails: () => [undefined] }))
vi.mock('./team-sidebar-lead-home', () => ({ useAgentHomePaneKey: () => null }))
vi.mock('./TeamSidebarMemberActions', () => ({ TeamSidebarMemberActions: () => null }))
vi.mock('./team-sidebar-host-header', () => ({
  TeamSidebarHostHeader: () => <span data-host-heading="">m1 Offline</span>,
  teamMachineOfGroup: () => null
}))

const { TeamSidebarAgents } = await import('./team-sidebar-sections')
const { leadHomeStatusOf } = await import('./agent-home-lead-status')

const lead = {
  paneKey: 'tab:lead',
  worktreeId: null,
  branch: null,
  name: 'Alfred',
  characterKey: null,
  host: { kind: 'local' },
  // Why attention with an idle condition: the card turns red for the owner's question alone.
  status: 'attention',
  condition: 'idle',
  liveAction: null,
  waitingOn: 0,
  ownerAsk: { ticket: 'ORCA-1652' }
} as unknown as TeamLeadCard

const m1 = { kind: 'remote', name: 'm1', environmentId: 'env-m1', reachable: false } as const
const pebble = {
  paneKey: 'seed:1600',
  worktreeId: null,
  name: 'Pebble',
  characterKey: null,
  host: m1,
  status: 'risk',
  condition: 'unreachable',
  needsYou: false,
  ask: null,
  liveAction: null,
  pr: null,
  queue: null,
  ticket: { identifier: 'ORCA-1600' }
} as unknown as TeamMemberCard

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
})

async function mountTeam(): Promise<void> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () =>
    root.render(
      <TeamSidebarAgents
        lead={lead}
        leadState={leadHomeStatusOf(lead, null).text}
        projectName="orca-oss"
        open
        onToggle={() => {}}
        questionCount={0}
        groups={[{ key: 'remote:env-m1', label: 'm1', reachable: false, members: [pebble] }]}
        look="plain"
        now={0}
        selectedPaneKey={null}
        machines={[]}
        onSelectLead={() => {}}
        onSelectMember={() => {}}
      />
    )
  )
}

describe('Team says each thing once (ORCA-1783)', () => {
  it("leaves the owner's question to Needs you: the lead row keeps a plain state and no ? mark", async () => {
    await mountTeam()
    const row = document.querySelector('[data-sidebar-team-row="lead"]')!
    expect(row.querySelector('[data-team-row-part="act"]')?.textContent).toBe('Ready')
    expect(row.textContent).not.toMatch(/Question on|Waiting for you|ORCA-1652/)
    expect(row.querySelector('[data-status-glyph="question"]')).toBeNull()
    expect(row.querySelector('[data-asks]')).toBeNull()
  })

  it('says a host is offline on its heading, not again on each member under it', async () => {
    await mountTeam()
    expect(document.querySelector('[data-host-heading]')?.textContent).toBe('m1 Offline')
    const member = document.querySelector('[data-sidebar-team-row="member"]')!
    expect(member.textContent).toContain('ORCA-1600')
    expect(member.textContent).not.toContain('Host unreachable')
  })
})
