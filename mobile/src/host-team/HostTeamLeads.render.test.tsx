import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

import { button, leader, member, NOW, texts } from '../team-drawer/team-sheet-render-fixtures'
import { hostLeadEntriesOf } from './host-team-model'
import { HostTeamLeads } from './HostTeamLeads'
import type { HostLeadsState } from './use-host-leads'

const LEADS = [
  {
    caller: { worktreeId: 'web::/a', terminalHandle: 'term-a', paneKey: 'tab-1:a' },
    project: 'web',
    state: {
      role: 'lead',
      lead: { autostart: false, cap: 4, agent: 'claude', label: 'Castillo' },
      worktree: { id: 'web::/a' },
      agents: [leader, member('m1', 'Alex', 'working'), member('m2', 'Nova', 'waiting')]
    }
  }
]

describe('HostTeamLeads', () => {
  let container: HTMLDivElement
  let root: Root
  const onOpenLead = vi.fn()
  const onShowWorkspaces = vi.fn()
  const refresh = vi.fn()

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    ;[onOpenLead, onShowWorkspaces, refresh].forEach((one) => one.mockReset())
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const show = (state: HostLeadsState) => {
    const entries = state.kind === 'ready' ? hostLeadEntriesOf(state.leads, [], NOW) : []
    act(() =>
      root.render(
        <HostTeamLeads
          leads={{ state, entries, refresh }}
          connected
          hostName="m1"
          onOpenLead={onOpenLead}
          onShowWorkspaces={onShowWorkspaces}
        />
      )
    )
  }

  it('lists each lead with its project, and opens the one tapped', () => {
    show({ kind: 'ready', leads: LEADS })

    expect(texts()).toEqual(expect.arrayContaining(['Lead', 'Castillo', 'web']))
    // Why: the Team count and Needs you header carry the asks; the lead card says only its own state.
    expect(texts().join(' ')).not.toContain('need you')
    act(() => button('Lead Castillo, web').click())
    expect(onOpenLead).toHaveBeenCalledWith(expect.objectContaining({ key: 'tab-1:a' }))
  })

  it('shows the lead as one compact row: name, a short status, no model or member count', () => {
    show({ kind: 'ready', leads: LEADS })
    const shown = texts().join(' ')

    expect(shown).toContain('Castillo')
    expect(shown).not.toContain('Coordinates')
    expect(shown).not.toContain('Opus')
  })

  it('says "Lead" once for a lead with no name of its own, as the desktop card does', () => {
    const unnamed = [
      {
        ...LEADS[0]!,
        state: { ...LEADS[0]!.state, lead: { ...LEADS[0]!.state.lead, label: 'Lead' } }
      }
    ]
    show({ kind: 'ready', leads: unnamed })

    expect(texts().filter((one) => one === 'Lead')).toHaveLength(2)
  })

  it('says no lead runs on the host and offers its projects, instead of an empty space', () => {
    show({ kind: 'ready', leads: [] })

    expect(texts().join(' ')).toContain('No lead is running on m1.')
    act(() => button('Choose a project').click())
    expect(onShowWorkspaces).toHaveBeenCalledTimes(1)
  })

  it('holds the leads place with lead-shaped placeholders while the first read is on its way', () => {
    show({ kind: 'loading' })

    expect(document.body.querySelector('[aria-label="Reading the team…"]')).not.toBeNull()
    expect(texts()).not.toContain('Castillo')
  })

  it('names a failed read and retries it', () => {
    show({ kind: 'error', message: 'The runtime is busy.' })

    expect(texts()).toContain('Could not read the team — The runtime is busy.')
    act(() => button('Retry').click())
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('tells an older host to update, with its workspaces one tap away', () => {
    show({ kind: 'unsupported' })

    expect(texts().join(' ')).toContain('older than the phone')
    act(() => button('Show workspaces').click())
    expect(onShowWorkspaces).toHaveBeenCalledTimes(1)
  })
})
