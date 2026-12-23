// @vitest-environment happy-dom
// ORCA-1783 review A2: with a member on another host selected, the Team icon counted the lead's own
// questions twice, once as the team's and once as "another project's".

import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WORKTREE_ID_SEPARATOR } from '../../../../shared/worktree/id'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type { GameOwnerQuestionHost } from '@/components/game-inbox/game-owner-questions-across-hosts'

const worktree = (repoId: string, path: string): string =>
  `${repoId}${WORKTREE_ID_SEPARATOR}${path}`
const LEAD_WORKTREE = worktree('repo-orca', '/w/orca')

const APP = {
  activeWorktreeId: LEAD_WORKTREE as string | null,
  activeWorkspaceExecutionHostId: null as string | null
}
vi.mock('@/store', () => ({
  useAppStore: (select: (state: typeof APP) => unknown) => select(APP)
}))
const PANEL: { target: { kind: 'local' } | { kind: 'environment'; environmentId: string } | null } =
  { target: { kind: 'local' } }
vi.mock('@/components/team-panel/use-team-panel-model', () => ({
  useTeamPanelTarget: () => PANEL.target
}))
const INBOX: { hosts: GameOwnerQuestionHost[] } = { hosts: [] }
vi.mock('@/components/game-inbox/game-inbox-app-state', () => ({
  useGameInboxAppState: (select: (state: typeof INBOX) => unknown) => select(INBOX)
}))

import { useOtherProjectQuestions } from './use-other-project-questions'

const question = (id: string, askedAt: string): GameOwnerQuestion =>
  ({ id, askedAt, question: id, options: [], answer: null }) as unknown as GameOwnerQuestion

beforeEach(() => {
  APP.activeWorktreeId = LEAD_WORKTREE
  APP.activeWorkspaceExecutionHostId = null
  PANEL.target = { kind: 'local' }
  INBOX.hosts = [
    {
      environmentId: null,
      status: 'ok',
      projects: [
        {
          repoId: 'repo-orca',
          repoName: 'orca',
          worktreeId: LEAD_WORKTREE,
          questions: [question('oq_lead', '2026-12-16T10:00:00Z')]
        }
      ]
    },
    {
      environmentId: 'env-mini',
      status: 'ok',
      projects: [
        {
          repoId: 'repo-cineco',
          repoName: 'cineco',
          worktreeId: worktree('repo-cineco', '/w/cineco'),
          questions: [question('oq_cineco', '2026-12-16T09:00:00Z')]
        }
      ]
    }
  ]
})

const ids = (questions: GameOwnerQuestion[]): string[] => questions.map((one) => one.id)

describe('useOtherProjectQuestions', () => {
  it('leaves out the lead’s project while its own workspace is active', () => {
    const { result } = renderHook(() => useOtherProjectQuestions(LEAD_WORKTREE))
    expect(ids(result.current)).toEqual(['oq_cineco'])
  })

  it('still leaves out the lead’s project while a member on another host is selected', () => {
    APP.activeWorktreeId = worktree('repo-orca-imac', '/home/w/nibbles')
    APP.activeWorkspaceExecutionHostId = 'runtime:env-imac'
    const { result } = renderHook(() => useOtherProjectQuestions(LEAD_WORKTREE))
    expect(ids(result.current)).toEqual(['oq_cineco'])
  })

  it('reads a lead on a paired host as that host’s project, not this computer’s', () => {
    PANEL.target = { kind: 'environment', environmentId: 'env-mini' }
    const cinecoLead = worktree('repo-cineco', '/w/cineco')
    APP.activeWorktreeId = cinecoLead
    APP.activeWorkspaceExecutionHostId = 'runtime:env-mini'
    const { result } = renderHook(() => useOtherProjectQuestions(cinecoLead))
    expect(ids(result.current)).toEqual(['oq_lead'])
  })

  it('with no lead shown, leaves out the active workspace’s project', () => {
    const { result } = renderHook(() => useOtherProjectQuestions(null))
    expect(ids(result.current)).toEqual(['oq_cineco'])
  })
})
