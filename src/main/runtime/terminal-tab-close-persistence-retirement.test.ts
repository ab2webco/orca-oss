import { describe, expect, it } from 'vitest'
import { getDefaultWorkspaceSession } from '../../shared/constants'
import type { WorkspaceSessionState } from '../../shared/workspace-session-state-types'
import { retireClosedTerminalTabFromPersistence } from './terminal-tab-close-persistence-retirement'

const WORKTREE_ID = 'repo::/wt'
const LEAF_A = '11111111-1111-4111-8111-111111111111'
const LEAF_B = '22222222-2222-4222-8222-222222222222'

function tab(id: string, ptyId: string | null) {
  return {
    id,
    ptyId,
    worktreeId: WORKTREE_ID,
    title: 'Terminal',
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: 1
  }
}

function session(overrides: Partial<WorkspaceSessionState>): WorkspaceSessionState {
  return {
    ...getDefaultWorkspaceSession(),
    terminalTopologyRevisionByRepoId: { repo: 1 },
    ...overrides
  }
}

describe('retireClosedTerminalTabFromPersistence', () => {
  it('retires every leaf of a split tab, bound or not', () => {
    const prior = session({
      tabsByWorktree: { [WORKTREE_ID]: [tab('split', 'pty-a')] },
      terminalLayoutsByTabId: {
        split: {
          root: {
            type: 'split',
            direction: 'vertical',
            first: { type: 'leaf', leafId: LEAF_A },
            second: { type: 'leaf', leafId: LEAF_B }
          },
          activeLeafId: LEAF_A,
          expandedLeafId: null,
          // Why LEAF_B unbound: its PTY died and its binding went with it.
          ptyIdsByLeafId: { [LEAF_A]: 'pty-a' }
        }
      },
      terminalPtyIncarnationsByPaneKey: { [`split:${LEAF_A}`]: 'incarnation-a' }
    })

    const next = retireClosedTerminalTabFromPersistence(prior, 'split')

    expect(next.tabsByWorktree[WORKTREE_ID]).toEqual([])
    expect(next.terminalLayoutsByTabId.split).toBeUndefined()
    expect(next.terminalPtyIncarnationsByPaneKey).toEqual({})
    expect(next.terminalTopologyRevisionByRepoId?.repo).toBeGreaterThan(1)
  })

  it('retires a layoutless legacy tab by its PTY', () => {
    const prior = session({ tabsByWorktree: { [WORKTREE_ID]: [tab('legacy', 'pty-legacy')] } })

    expect(
      retireClosedTerminalTabFromPersistence(prior, 'legacy').tabsByWorktree[WORKTREE_ID]
    ).toEqual([])
  })

  it('returns the same session for a tab it does not list', () => {
    const prior = session({ tabsByWorktree: { [WORKTREE_ID]: [tab('other', 'pty-other')] } })

    expect(retireClosedTerminalTabFromPersistence(prior, 'missing')).toBe(prior)
  })
})
