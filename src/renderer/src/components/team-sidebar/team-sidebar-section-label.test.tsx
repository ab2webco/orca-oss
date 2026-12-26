// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TeamSidebarSectionLabel } from './team-sidebar-sections'

afterEach(cleanup)

describe('TeamSidebarSectionLabel', () => {
  // Why (ORCA-1783): keys drawn beside every heading read as clutter; the tooltip names them.
  it('keeps a shortcut in the title tooltip and draws no key caps', () => {
    const view = render(
      <TooltipProvider>
        <TeamSidebarSectionLabel
          title="Leads"
          count={2}
          shortcuts={[
            { combo: { keys: ['Ctrl', 'Shift', 'L'], doubleTap: false }, title: 'Go to the lead' }
          ]}
        />
      </TooltipProvider>
    )

    const heading = view.container.querySelector('h3')!
    expect(heading.textContent).toBe('Leads2')
    expect(heading.querySelector('[data-team-sidebar-shortcut]')?.textContent).toBe('Leads')
  })
})
