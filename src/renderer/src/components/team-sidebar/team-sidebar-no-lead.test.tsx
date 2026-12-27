// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { teamSidebarProjectLead } from './team-sidebar-leads'
import { TeamSidebarNoLead } from './team-sidebar-no-lead'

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
  offline: false,
  ...overrides
})

afterEach(cleanup)

describe('teamSidebarProjectLead', () => {
  it("finds the open project's lead on any host, and none when only other projects have one", () => {
    const other = row({ key: 'local:term_2', projectName: 'orca-oss', current: false })
    expect(teamSidebarProjectLead([other, row()])).toEqual(row())
    expect(teamSidebarProjectLead([other])).toBeNull()
  })
})

describe('TeamSidebarNoLead', () => {
  it('offers one Start lead, and Set up project only while the project is not set up', () => {
    const props = {
      projectName: 'helpdesk_netsat',
      hasProject: true,
      onAddProject: vi.fn(),
      onStart: vi.fn(),
      onSetUp: vi.fn()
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
      hasProject: true,
      onAddProject: vi.fn(),
      configured: true,
      onStart: vi.fn(),
      onSetUp: vi.fn()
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
        hasProject={false}
        onAddProject={onAddProject}
        configured={false}
        onStart={vi.fn()}
        onSetUp={vi.fn()}
      />
    )
    expect(view.queryByText(/No lead/)).toBeNull()
    expect(view.getAllByRole('button').map((one) => one.textContent)).toEqual(['Add project'])
    fireEvent.click(view.getByRole('button', { name: 'Add project' }))
    expect(onAddProject).toHaveBeenCalledOnce()
  })
})
