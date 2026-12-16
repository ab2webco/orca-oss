// @vitest-environment happy-dom
// ORCA-1783: All teams is reachable from Team once there is more than one team or another project
// waits on the person; a single project with nothing elsewhere keeps its sidebar as it was.

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const STATE = { overview: false, total: 0, others: 0 }
vi.mock('./team-sidebar-store', () => ({
  useTeamSidebarStore: (select: (s: { overview: boolean }) => unknown) =>
    select({ overview: STATE.overview })
}))
vi.mock('@/components/game-inbox/use-other-game-inbox-groups', () => ({
  useOpenGameOwnerQuestionCount: () => STATE.total,
  useOtherGameInboxGroups: () =>
    STATE.others > 0
      ? [
          {
            key: 'cin',
            questions: Array.from({ length: STATE.others }, (_, at) => ({
              id: `oq_${at}`,
              askedAt: '2026-12-16T10:00:00Z'
            }))
          }
        ]
      : []
}))
const openTeamsOverview = vi.fn()
const closeTeamsOverview = vi.fn()
vi.mock('./teams-home-open', () => ({
  openTeamsOverview: () => openTeamsOverview(),
  closeTeamsOverview: () => closeTeamsOverview()
}))

import { TeamSidebarOverviewRow } from './team-sidebar-overview-row'

const row = (): HTMLElement | null => document.querySelector('[data-team-sidebar-overview]')

beforeEach(() => {
  Object.assign(STATE, { overview: false, total: 0, others: 0 })
  openTeamsOverview.mockClear()
  closeTeamsOverview.mockClear()
})
afterEach(cleanup)

describe('Team sidebar: All teams row', () => {
  it('stays out of a single project with nothing waiting elsewhere', () => {
    render(<TeamSidebarOverviewRow teams={1} />)
    expect(row()).toBeNull()
  })

  it('shows with two teams and opens All teams', () => {
    render(<TeamSidebarOverviewRow teams={2} />)
    fireEvent.click(row()!)
    expect(openTeamsOverview).toHaveBeenCalledTimes(1)
  })

  it('shows with one team when another project asks, counting every open question', () => {
    Object.assign(STATE, { total: 3, others: 2 })
    render(<TeamSidebarOverviewRow teams={1} />)
    expect(row()!.querySelector('[data-team-sidebar-overview-asks="3"]')?.textContent).toBe(
      '3 need you'
    )
  })

  it('closes All teams when it is open', () => {
    STATE.overview = true
    render(<TeamSidebarOverviewRow teams={2} />)
    expect(row()!.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(row()!)
    expect(closeTeamsOverview).toHaveBeenCalledTimes(1)
  })
})
