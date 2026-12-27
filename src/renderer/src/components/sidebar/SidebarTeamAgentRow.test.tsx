// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'
import { teamRowOfWorktree } from './sidebar-team-roster'
import { SidebarTeamAgentRow } from './SidebarTeamAgentRow'

const NOW = Date.UTC(2026, 10, 9, 12, 0, 0)

const lead: TeamLeadCard = {
  paneKey: 'pane-lead',
  terminalHandle: 'term-lead',
  worktreeId: 'wt-main',
  host: { kind: 'local' },
  name: 'Castle',
  agentType: 'claude',
  status: 'working',
  condition: 'working',
  since: NOW - 13 * 3_600_000,
  liveAction: null,
  model: null,
  account: null,
  characterKey: 'hero',
  branch: 'main',
  ownerAsk: null
}

function member(overrides: Partial<TeamMemberCard> = {}): TeamMemberCard {
  return {
    paneKey: 'pane-m',
    terminalHandle: 'term-m',
    worktreeId: 'wt-m',
    host: { kind: 'local' },
    name: 'Squire',
    agentType: 'claude',
    status: 'working',
    condition: 'working',
    since: NOW - 4 * 60_000,
    liveAction: null,
    model: null,
    account: null,
    characterKey: null,
    ticket: {
      identifier: 'ORCA-1034',
      title: null,
      url: null,
      statusGroup: null
    },
    flowPhase: null,
    summary: null,
    pr: null,
    needsYou: false,
    limitResetsAt: null,
    found: false,
    ...overrides
  }
}

const model = (members: TeamMemberCard[]): Pick<TeamPanelGameModel, 'lead' | 'members'> => ({
  lead,
  members
})

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await i18n.changeLanguage('en')
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
})

async function render(element: React.JSX.Element): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(element))
  return host
}

describe('teamRowOfWorktree', () => {
  it('finds the lead and a member by their worktree', () => {
    const squire = member()
    expect(teamRowOfWorktree(model([squire]), 'wt-main')).toEqual({
      role: 'lead',
      card: lead
    })
    expect(teamRowOfWorktree(model([squire]), 'wt-m')).toEqual({
      role: 'member',
      card: squire
    })
  })

  it('leaves a worktree outside the team as a plain card', () => {
    expect(teamRowOfWorktree(model([member()]), 'wt-other')).toBeNull()
    expect(teamRowOfWorktree(null, 'wt-m')).toBeNull()
  })
})

describe('SidebarTeamAgentRow (V30 row)', () => {
  it('draws the state dot, the kind icon, the bold name and the age, in that order', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member() }}
        look="game"
        showPr
        now={NOW}
        since={member().since}
      />
    )
    const row = host.querySelector('[data-sidebar-team-row="member"]')!
    const parts = [...row.querySelectorAll('[data-team-row-part]')].map((child) =>
      child.getAttribute('data-team-row-part')
    )
    expect(parts).toEqual(['state', 'kind', 'name', 'age'])
    expect(
      row.querySelector('[data-team-row-part="state"] [data-status-glyph="spinner"]')
    ).not.toBeNull()
    expect(row.querySelector('[data-team-row-part="kind"]')!.getAttribute('data-kind')).toBe(
      'branch'
    )
    const name = row.querySelector('[data-team-row-part="name"]')!
    expect(name.querySelector('b')!.textContent).toBe('Squire')
    expect(row.querySelector('[data-team-row-ticket]')!.textContent).toBe('ORCA-1034')
    expect(row.querySelector('[data-team-row-part="age"]')!.textContent).toBe('4 min')
  })

  it('shows the PR icon coloured by CI when the member has a PR', async () => {
    const pr = {
      provider: 'github' as const,
      number: 923,
      title: 'Logins',
      url: 'https://example.test/pr/923',
      state: 'open' as const,
      ci: 'success' as const,
      verdict: null,
      perfectMerge: null
    }
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member({ pr }) }}
        look="game"
        showPr
        now={NOW}
        since={null}
      />
    )
    const kind = host.querySelector('[data-team-row-part="kind"]')!
    expect(kind.getAttribute('data-kind')).toBe('pr')
    expect(kind.getAttribute('data-ci-tone')).toBe('success')
  })

  it('keeps the branch icon when the card display hides PR links', async () => {
    const pr = {
      provider: 'github' as const,
      number: 923,
      title: 'Logins',
      url: 'https://example.test/pr/923',
      state: 'open' as const,
      ci: 'failure' as const,
      verdict: null,
      perfectMerge: null
    }
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member({ pr }) }}
        look="game"
        showPr={false}
        now={NOW}
        since={null}
      />
    )
    expect(host.querySelector('[data-team-row-part="kind"]')!.getAttribute('data-kind')).toBe(
      'branch'
    )
  })

  it('names a member by its ticket only in plain mode', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member() }}
        look="plain"
        showPr
        now={NOW}
        since={null}
      />
    )
    const name = host.querySelector('[data-team-row-part="name"]')!
    expect(name.querySelector('b')!.textContent).toBe('ORCA-1034')
    expect(name.querySelector('[data-team-row-ticket]')).toBeNull()
  })

  // Why: a member launched without a roster name carries its ticket and title as its name.
  it('names a member with no character by its ticket once in game mode', async () => {
    const card = member({
      name: 'ORCA-1034 Replace marketing-site people photos',
      ticket: {
        identifier: 'ORCA-1034',
        title: null,
        url: null,
        statusGroup: null
      }
    })
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card }}
        look="game"
        showPr
        now={NOW}
        since={null}
      />
    )
    const name = host.querySelector('[data-team-row-part="name"]')!
    expect(name.querySelector('b')!.textContent).toBe('ORCA-1034')
    expect(name.querySelector('[data-team-row-ticket]')).toBeNull()
  })

  // Why: a long name that only mentions its ticket at the end is still a name, never cut to the ticket.
  it('keeps a long name that mentions its ticket at the end', async () => {
    const card = member({
      name: 'Kaelthas Sunstrider Keeper ORCA-957',
      ticket: { identifier: 'ORCA-957', title: null, url: null, statusGroup: null }
    })
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card }}
        look="game"
        showPr
        now={NOW}
        since={null}
      />
    )
    const name = host.querySelector('[data-team-row-part="name"]')!
    expect(name.querySelector('b')!.textContent).toBe('Kaelthas Sunstrider Keeper ORCA-957')
  })

  it('marks a member that needs you with the question glyph', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{
          role: 'member',
          card: member({ status: 'attention', needsYou: true })
        }}
        look="game"
        showPr
        now={NOW}
        since={null}
      />
    )
    expect(host.querySelector('[data-status-glyph="question"]')).not.toBeNull()
  })

  it('says a permission prompt by its line alone, with no question glyph (ORCA-1783)', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{
          role: 'member',
          card: member({
            status: 'attention',
            needsYou: true,
            ask: { kind: 'permission', tool: 'Bash' }
          })
        }}
        look="game"
        showPr
        now={NOW}
        since={null}
        lines={{ activity: { text: 'Permission prompt: Bash', asks: true }, extra: null }}
      />
    )
    expect(host.querySelector('[data-status-glyph="question"]')).toBeNull()
    expect(host.querySelector('[data-asks]')?.textContent).toBe('Permission prompt: Bash')
  })

  it('crowns the lead and prints its branch beside the name', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: lead }}
        look="game"
        showPr
        now={NOW}
        since={lead.since}
      />
    )
    const row = host.querySelector('[data-sidebar-team-row="lead"]')!
    const name = row.querySelector('[data-team-row-part="name"]')!
    expect(name.querySelector('[data-game-lead-crown]')).not.toBeNull()
    expect(name.querySelector('b')!.textContent).toBe('Castle')
    expect(row.querySelector('[data-team-row-ticket]')!.textContent).toBe('main')
    expect(row.querySelector('[data-team-row-part="age"]')!.textContent).toBe('13 h')
  })

  // Why (ORCA-1783): Team's lead row is face, name, state and time; the crown and icon repeated the face.
  it("draws Team's lead plain: no crown or branch icon, and only the branch it is given", async () => {
    const plain = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: lead }}
        look="game"
        showPr
        now={NOW}
        since={lead.since}
        lines={{ activity: { text: 'Waiting on you', asks: true }, extra: null }}
        plainLeadBranch={null}
      />
    )
    const row = plain.querySelector('[data-sidebar-team-row="lead"]')!
    const parts = [...row.querySelectorAll('[data-team-row-part]')].map((child) =>
      child.getAttribute('data-team-row-part')
    )
    expect(parts).toEqual(['state', 'name', 'age', 'act'])
    expect(row.querySelector('[data-game-lead-crown]')).toBeNull()
    expect(row.querySelector('[data-team-row-ticket]')).toBeNull()
    expect(row.querySelector('[data-team-row-part="name"]')!.textContent).toBe('Castle')

    const offMain = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: lead }}
        look="game"
        showPr
        now={NOW}
        since={lead.since}
        plainLeadBranch="refs/heads/fix-sidebar"
      />
    )
    expect(offMain.querySelector('[data-team-row-ticket]')!.textContent).toBe('fix-sidebar')
  })

  it('prints the lead branch without its refs/heads/ prefix', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: { ...lead, branch: 'refs/heads/main' } }}
        look="game"
        showPr
        now={NOW}
        since={null}
      />
    )
    expect(host.querySelector('[data-team-row-ticket]')!.textContent).toBe('main')
  })

  it('prints the age it is given, so a lead without stateSince still shows one', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: { ...lead, since: null } }}
        look="game"
        showPr
        now={NOW}
        since={NOW - 2 * 3_600_000}
      />
    )
    expect(host.querySelector('[data-team-row-part="age"]')!.textContent).toBe('2 h')
  })

  it('draws a member under the lead as a child row with the tree connector', async () => {
    const child = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member() }}
        look="game"
        showPr
        now={NOW}
        since={null}
        child
      />
    )
    expect(
      child.querySelector('[data-sidebar-team-row]')!.hasAttribute('data-team-row-child')
    ).toBe(true)
    const top = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: lead }}
        look="game"
        showPr
        now={NOW}
        since={null}
      />
    )
    expect(top.querySelector('[data-sidebar-team-row]')!.hasAttribute('data-team-row-child')).toBe(
      false
    )
  })

  it('keeps the tree connector on the name line when act-lines make the row taller', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member() }}
        look="game"
        showPr
        now={NOW}
        since={null}
        child
        lines={{ activity: { text: 'Editing files', asks: false }, extra: 'm1' }}
      />
    )
    const row = host.querySelector('[data-sidebar-team-row]')!
    const nameLine = row.querySelector('[data-team-row-part="name"]')!.parentElement!
    // Why: `before:bottom-1/2` on the whole row would land the elbow between the two act-lines.
    expect(row.className).not.toContain('before:')
    expect(nameLine.className).toContain('before:bottom-1/2')
    expect(nameLine.className).toContain('h-6.5')
  })

  it('draws the activity line and the extra line under the name, as V30 act-lines', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member() }}
        look="game"
        showPr
        now={NOW}
        since={null}
        lines={{
          activity: { text: 'Waiting for your answer', asks: true },
          extra: 'm1 · @fabiana'
        }}
      />
    )
    const row = host.querySelector('[data-sidebar-team-row="member"]')!
    const parts = [...row.querySelectorAll('[data-team-row-part]')].map((child) =>
      child.getAttribute('data-team-row-part')
    )
    expect(parts).toEqual(['state', 'kind', 'name', 'age', 'act', 'extra'])
    const act = row.querySelector('[data-team-row-part="act"]')!
    expect(act.textContent).toBe('Waiting for your answer')
    expect(act.hasAttribute('data-asks')).toBe(true)
    expect(row.querySelector('[data-team-row-part="extra"]')!.textContent).toBe('m1 · @fabiana')
  })

  it('draws no line it was not given', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: lead }}
        look="game"
        showPr
        now={NOW}
        since={null}
        lines={{
          activity: { text: 'Orchestrating · Bash', asks: false },
          extra: null
        }}
      />
    )
    const act = host.querySelector('[data-team-row-part="act"]')!
    expect(act.hasAttribute('data-asks')).toBe(false)
    expect(host.querySelector('[data-team-row-part="extra"]')).toBeNull()
  })

  it('calls the lead by its role in plain mode', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: lead }}
        look="plain"
        showPr
        now={NOW}
        since={null}
      />
    )
    expect(host.querySelector('[data-team-row-part="name"] b')!.textContent).toBe('Lead')
  })

  it('says the age is time in the current state, in English and Spanish', async () => {
    const age = (host: HTMLElement): Element => host.querySelector('[data-team-row-part="age"]')!
    const row = (since: number): React.JSX.Element => (
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member() }}
        look="game"
        showPr
        now={NOW}
        since={since}
      />
    )
    const en = await render(row(NOW - 4 * 60_000))
    expect(age(en).getAttribute('title')).toBe('In this state for 4 min')
    expect(age(en).getAttribute('aria-label')).toBe('In this state for 4 min')
    const enNow = await render(row(NOW - 20_000))
    expect(age(enNow).getAttribute('title')).toBe('In this state for less than a minute')

    await i18n.changeLanguage('es')
    const es = await render(row(NOW - 3 * 60_000))
    expect(age(es).getAttribute('title')).toBe('En este estado desde hace 3 min')
    expect(age(es).getAttribute('aria-label')).toBe('En este estado desde hace 3 min')
    const esNow = await render(row(NOW - 20_000))
    expect(age(esNow).getAttribute('aria-label')).toBe(
      'En este estado desde hace menos de un minuto'
    )
  })

  it('labels the lead row that falls back to its pane state start the same way', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'lead', card: { ...lead, since: null } }}
        look="game"
        showPr
        now={NOW}
        since={NOW - 2 * 3_600_000}
      />
    )
    expect(host.querySelector('[data-team-row-part="age"]')!.getAttribute('aria-label')).toBe(
      'In this state for 2 h'
    )
  })

  it('labels no age it does not have', async () => {
    const host = await render(
      <SidebarTeamAgentRow
        row={{ role: 'member', card: member() }}
        look="game"
        showPr
        now={NOW}
        since={null}
      />
    )
    const age = host.querySelector('[data-team-row-part="age"]')!
    expect(age.hasAttribute('title')).toBe(false)
    expect(age.hasAttribute('aria-label')).toBe(false)
  })
})
