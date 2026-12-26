// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state: {
  activeWorktreeId: string | null
  repos: { id: string; displayName: string }[]
  worktreesByRepo: Record<string, { id: string; repoId: string }[]>
  openModal: () => void
} = { activeWorktreeId: null, repos: [], worktreesByRepo: {}, openModal: () => undefined }
vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) => select(state)
}))
vi.mock('@/components/team-panel/team-panel-setting-layers', () => ({
  useProjectSettingLayers: () => ({ layers: { project: { lead: 'x' } }, read: true })
}))
vi.mock('@/components/team-panel/lead-start-pending', () => ({
  useLeadStartPending: (select: (s: unknown) => unknown) => select({ startedAt: {} })
}))
vi.mock('./team-start-lead', () => ({
  TeamStartLeadButton: () => <button type="button">Start lead</button>
}))

const { TeamSidebarNoLeadConnected } = await import('./team-sidebar-no-lead')

const renderConnected = () =>
  render(
    <TeamSidebarNoLeadConnected
      projectRows={[]}
      projectLead={null}
      onStart={vi.fn()}
      onSetUp={vi.fn()}
      onSelectLead={vi.fn()}
    />
  )

beforeEach(() => {
  state.repos = [{ id: 'r-orca', displayName: 'orca-oss' }]
  state.worktreesByRepo = { 'r-orca': [{ id: 'w-orca', repoId: 'r-orca' }] }
})
afterEach(cleanup)

describe('TeamSidebarNoLeadConnected', () => {
  // Why: with no workspace open, 'No lead in this project' sat under a listed lead (ORCA-1783).
  it('says nothing with no workspace open, so no lead reads as missing', () => {
    state.activeWorktreeId = null

    const view = renderConnected()

    expect(view.container.textContent).toBe('')
  })

  it('offers Start lead for the open project without naming it again under the header', () => {
    state.activeWorktreeId = 'w-orca'

    const view = renderConnected()

    expect(view.getByText('No lead in this project')).toBeTruthy()
    expect(view.queryByText(/orca-oss/)).toBeNull()
    expect(view.getByRole('button', { name: 'Start lead' })).toBeTruthy()
  })
})
