import { describe, expect, it } from 'vitest'
import {
  hydratedRightSidebarTab,
  isAgentRightSidebarTab,
  persistableRightSidebarTab
} from './agent-right-sidebar-tab'

describe('agent right sidebar tabs', () => {
  it('saves the agent tabs as Explorer, since the selection they follow does not survive a restart', () => {
    expect(persistableRightSidebarTab('agent')).toBe('explorer')
    expect(persistableRightSidebarTab('agent-connectors')).toBe('explorer')
    expect(persistableRightSidebarTab('agent-inbox')).toBe('explorer')
    expect(persistableRightSidebarTab('agent-prs')).toBe('explorer')
    expect(persistableRightSidebarTab('explorer')).toBe('explorer')
    expect(isAgentRightSidebarTab('agent')).toBe(true)
    expect(isAgentRightSidebarTab('team')).toBe(false)
  })

  it('keeps an open agent tab through any saved state coming back, its own Team echo or an older save', () => {
    expect(hydratedRightSidebarTab('agent', 'team')).toBe('agent')
    expect(hydratedRightSidebarTab('agent-connectors', 'team')).toBe('agent-connectors')
    expect(hydratedRightSidebarTab('agent-inbox', 'explorer')).toBe('agent-inbox')
    expect(hydratedRightSidebarTab('agent-prs', 'explorer')).toBe('agent-prs')
    expect(hydratedRightSidebarTab('agent', 'explorer')).toBe('agent')
  })

  it('takes the saved tab when no agent tab is open', () => {
    expect(hydratedRightSidebarTab('vault', 'team')).toBe('team')
    expect(hydratedRightSidebarTab('explorer', 'checks')).toBe('checks')
  })
})
