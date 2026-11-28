// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamDroppedAgent } from '../../../../shared/team-panel-dropped-agents'
import type { TeamLeadCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
  getIntlLocale: () => 'en'
}))
vi.mock('./use-team-lead-prompt', () => ({ useTeamLeadPrompt: () => null }))

const { TeamTabContent } = await import('./TeamTabContent')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
})

const lead = {
  paneKey: 'tab-lead:leaf',
  terminalHandle: 'term-lead',
  worktreeId: 'wt-main',
  host: { kind: 'local' },
  name: 'Castle',
  status: 'working',
  condition: 'working',
  since: null,
  liveAction: null,
  model: null
} as unknown as TeamLeadCard

async function render(dropped?: TeamDroppedAgent[]): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  const model = {
    kind: 'team',
    lead,
    advisor: null,
    members: [],
    xp: null,
    stopped: null,
    ...(dropped ? { dropped } : {})
  }
  await act(async () => {
    root.render(
      <TeamTabContent
        model={model as unknown as TeamPanelGameModel}
        look="game"
        selectTab={vi.fn()}
        now={0}
        onOpenTasks={vi.fn()}
      />
    )
  })
  return container
}

const rowsOf = (container: HTMLElement): HTMLElement[] => [
  ...container.querySelectorAll<HTMLElement>('[data-team-dropped]')
]

// ORCA-1485: a dropped session still runs, so the Team tab lists it under the members.
describe('the Team tab with dropped sessions', () => {
  it('lists each one with its ticket, host and branch, after the members', async () => {
    const container = await render([
      {
        paneKey: 'tab-5:one',
        name: 'Merlin',
        ticket: 'ORCA-77',
        host: { kind: 'remote', name: 'm1', environmentId: 'env-m1', reachable: true },
        branch: 'fab/orca-77'
      },
      {
        paneKey: 'tab-6:two',
        name: 'ORCA-78',
        ticket: 'ORCA-78',
        host: { kind: 'local' },
        branch: null
      }
    ])
    const section = container.querySelector<HTMLElement>('[data-team-dropped-section]')!

    expect(section.textContent).toContain('Dropped · 2')
    expect(section.parentElement!.lastElementChild).toBe(section)
    const [remote, local] = rowsOf(container)
    expect(remote.textContent).toContain('Merlin')
    expect(remote.textContent).toContain('ORCA-77')
    expect(remote.querySelector('[data-team-host]')!.textContent).toBe('m1')
    expect(remote.textContent).toContain('fab/orca-77')
    // Why once: a session named by its ticket shows that ticket only as its name.
    expect(local.textContent!.match(/ORCA-78/g)).toHaveLength(1)
    expect(local.querySelector('[data-team-host]')!.textContent).toBe('This computer')
  })

  it('shows no section while the lead dropped nothing', async () => {
    expect((await render()).querySelector('[data-team-dropped-section]')).toBeNull()
    expect((await render([])).querySelector('[data-team-dropped-section]')).toBeNull()
  })
})
