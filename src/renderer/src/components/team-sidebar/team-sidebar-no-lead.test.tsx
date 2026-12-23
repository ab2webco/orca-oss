// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { TeamSidebarNoLead } from './team-sidebar-no-lead'

vi.mock('./team-sidebar-project-settings', () => ({ TeamSidebarProjectSettings: () => null }))

const row = (overrides: Partial<TeamSidebarLeadRow> = {}): TeamSidebarLeadRow => ({
  key: 'imac:term_1',
  hostId: 'imac',
  handle: 'term_1',
  paneKey: 'pane-1',
  worktreeId: 'wt-1',
  label: 'Alfred',
  projectName: 'helpdesk_netsat',
  hostLabel: 'iMac',
  since: null,
  unproven: false,
  current: true,
  team: null,
  ...overrides
})

afterEach(cleanup)

describe('TeamSidebarNoLead', () => {
  // Why: the owner saw 'No lead in this project' and 'Start the lead' while Alfred ran on the iMac.
  it('shows the project lead that runs on a paired host, selects it on click, and never offers a start', () => {
    const onSelectLead = vi.fn()
    const view = render(
      <TeamSidebarNoLead
        projectName="helpdesk_netsat"
        projectLead={row()}
        hasProject
        onAddProject={vi.fn()}
        configured
        onStart={null}
        onSetUp={null}
        onSelectLead={onSelectLead}
      />
    )

    fireEvent.click(view.getByRole('button', { name: 'Alfred · iMac' }))

    expect(onSelectLead).toHaveBeenCalledWith(row())
    // Why no 'on': the machine reads as its host label does everywhere else.
    expect(view.queryByText(/ on |· en /)).toBeNull()
    expect(view.queryByRole('button', { name: /Start/ })).toBeNull()
    expect(view.queryByText(/No lead/)).toBeNull()
  })

  it('offers one Start lead, and Set up project only while the project is not set up', () => {
    const props = {
      projectName: 'helpdesk_netsat',
      projectLead: null,
      hasProject: true,
      onAddProject: vi.fn(),
      onStart: vi.fn(),
      onSetUp: vi.fn(),
      onSelectLead: vi.fn()
    }
    const bare = render(<TeamSidebarNoLead {...props} configured={false} />)
    expect(bare.getByText('No lead in helpdesk_netsat')).toBeTruthy()
    expect(bare.getAllByRole('button').map((one) => one.textContent)).toEqual([
      'Start lead',
      'Set up project'
    ])
    cleanup()

    const ready = render(<TeamSidebarNoLead {...props} configured />)
    expect(ready.getAllByRole('button').map((one) => one.textContent)).toEqual(['Start lead'])
    expect(ready.queryByText(/ticket/i)).toBeNull()
  })

  // Why (ORCA-1757): a plain Claude working in a project with no lead showed nowhere in Team.
  it('says how many agents work here, beside Start lead, and nothing while none works', () => {
    const props = {
      projectName: 'koombea-ci',
      projectLead: null,
      hasProject: true,
      onAddProject: vi.fn(),
      configured: true,
      onStart: vi.fn(),
      onSetUp: vi.fn(),
      onSelectLead: vi.fn()
    }
    const busy = render(<TeamSidebarNoLead {...props} workingHere={2} />)
    expect(busy.getByText('2 agents working here')).toBeTruthy()
    expect(busy.getAllByRole('button').map((one) => one.textContent)).toEqual(['Start lead'])
    cleanup()

    const one = render(<TeamSidebarNoLead {...props} workingHere={1} />)
    expect(one.getByText('1 agent working here')).toBeTruthy()
    cleanup()

    const idle = render(<TeamSidebarNoLead {...props} />)
    expect(idle.queryByText(/working here/)).toBeNull()
  })

  // Why: with no project at all the owner saw 'No lead in this project' and a greyed Start lead.
  it('with no project offers only Add project, never a lead or a setup for a project that is not there', () => {
    const onAddProject = vi.fn()
    const view = render(
      <TeamSidebarNoLead
        projectName={null}
        projectLead={null}
        hasProject={false}
        onAddProject={onAddProject}
        configured={false}
        onStart={vi.fn()}
        onSetUp={vi.fn()}
        onSelectLead={vi.fn()}
      />
    )
    expect(view.queryByText(/No lead/)).toBeNull()
    expect(view.getAllByRole('button').map((one) => one.textContent)).toEqual(['Add project'])
    fireEvent.click(view.getByRole('button', { name: 'Add project' }))
    expect(onAddProject).toHaveBeenCalledOnce()
  })

  describe('compact, atop the one list (ORCA-1783)', () => {
    const props = {
      projectName: 'helpdesk_netsat',
      projectLead: null,
      onAddProject: vi.fn(),
      onStart: vi.fn(),
      onSelectLead: vi.fn(),
      compact: true
    }

    it('keeps Set up project under Start while the project is not set up', () => {
      const onSetUp = vi.fn()
      const bare = render(
        <TeamSidebarNoLead {...props} hasProject configured={false} onSetUp={onSetUp} />
      )
      expect(bare.getAllByRole('button').map((one) => one.textContent)).toEqual([
        'Start lead',
        'Set up project'
      ])
      fireEvent.click(bare.getByRole('button', { name: 'Set up project' }))
      expect(onSetUp).toHaveBeenCalledOnce()
      cleanup()

      const ready = render(<TeamSidebarNoLead {...props} hasProject configured onSetUp={onSetUp} />)
      expect(ready.getAllByRole('button').map((one) => one.textContent)).toEqual(['Start lead'])
    })

    it('with no project offers only Add project, as the full view does', () => {
      const view = render(
        <TeamSidebarNoLead {...props} hasProject={false} configured={false} onSetUp={vi.fn()} />
      )
      expect(view.queryByText(/No lead/)).toBeNull()
      expect(view.getAllByRole('button').map((one) => one.textContent)).toEqual(['Add project'])
    })
  })
})
