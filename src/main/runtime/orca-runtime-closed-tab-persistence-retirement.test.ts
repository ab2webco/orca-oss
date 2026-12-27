import { describe, expect, it, vi } from 'vitest'
import { getDefaultWorkspaceSession } from '../../shared/constants'
import { makePaneKey } from '../../shared/stable-pane-id'
import type { WorkspaceSessionState } from '../../shared/workspace-session-state-types'
import { sanitizeWorkspaceSessionTerminalRetirements } from './mobile-session-terminal-persistence-retirement'
import { OrcaRuntimeService } from './orca-runtime'

const REPO_ID = 'repo-closed-tab'
const WORKTREE_PATH = '/tmp/closed-tab'
const WORKTREE_ID = `${REPO_ID}::${WORKTREE_PATH}`
const CLOSED_TAB = 'tab-closed'
const KEPT_TAB = 'tab-kept'
const CLOSED_LEAF = '11111111-1111-4111-8111-111111111111'
const SPLIT_LEAF = '33333333-3333-4333-8333-333333333333'
const KEPT_LEAF = '22222222-2222-4222-8222-222222222222'
const DEAD_PTY = 'pty-dead'
const SPLIT_PTY = 'pty-split'
const KEPT_PTY = 'pty-kept'

function terminalTab(id: string, ptyId: string, sortOrder: number) {
  return {
    id,
    ptyId,
    worktreeId: WORKTREE_ID,
    title: 'Terminal',
    customTitle: null,
    color: null,
    sortOrder,
    createdAt: 1
  }
}

function unifiedTerminalTab(id: string) {
  return {
    id,
    entityId: id,
    groupId: 'group',
    worktreeId: WORKTREE_ID,
    contentType: 'terminal' as const,
    label: 'Terminal',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1
  }
}

function priorSession(options: { split?: boolean } = {}): WorkspaceSessionState {
  const closedRoot = options.split
    ? {
        type: 'split' as const,
        direction: 'horizontal' as const,
        first: { type: 'leaf' as const, leafId: CLOSED_LEAF },
        second: { type: 'leaf' as const, leafId: SPLIT_LEAF }
      }
    : { type: 'leaf' as const, leafId: CLOSED_LEAF }
  return {
    ...getDefaultWorkspaceSession(),
    activeWorktreeId: WORKTREE_ID,
    tabsByWorktree: {
      [WORKTREE_ID]: [terminalTab(CLOSED_TAB, DEAD_PTY, 0), terminalTab(KEPT_TAB, KEPT_PTY, 1)]
    },
    terminalLayoutsByTabId: {
      [CLOSED_TAB]: {
        root: closedRoot,
        activeLeafId: CLOSED_LEAF,
        expandedLeafId: null,
        ptyIdsByLeafId: {
          [CLOSED_LEAF]: DEAD_PTY,
          ...(options.split ? { [SPLIT_LEAF]: SPLIT_PTY } : {})
        }
      },
      [KEPT_TAB]: {
        root: { type: 'leaf', leafId: KEPT_LEAF },
        activeLeafId: KEPT_LEAF,
        expandedLeafId: null,
        ptyIdsByLeafId: { [KEPT_LEAF]: KEPT_PTY }
      }
    },
    terminalPtyIncarnationsByPaneKey: {
      [makePaneKey(CLOSED_TAB, CLOSED_LEAF)]: 'incarnation-closed',
      ...(options.split ? { [makePaneKey(CLOSED_TAB, SPLIT_LEAF)]: 'incarnation-split' } : {}),
      [makePaneKey(KEPT_TAB, KEPT_LEAF)]: 'incarnation-kept'
    },
    unifiedTabs: { [WORKTREE_ID]: [unifiedTerminalTab(CLOSED_TAB), unifiedTerminalTab(KEPT_TAB)] },
    tabGroups: {
      [WORKTREE_ID]: [
        {
          id: 'group',
          worktreeId: WORKTREE_ID,
          activeTabId: CLOSED_TAB,
          tabOrder: [CLOSED_TAB, KEPT_TAB]
        }
      ]
    },
    // Why: a revision above 0 makes the host membership authoritative over renderer writes.
    terminalTopologyRevisionByRepoId: { [REPO_ID]: 3 }
  }
}

/** The renderer's own write after its tab left the window: it no longer lists the closed tab. */
function rendererWriteWithout(session: WorkspaceSessionState, tabId: string) {
  const { terminalTopologyRevisionByRepoId: _hostOwned, ...rendererFields } = session
  return {
    ...rendererFields,
    tabsByWorktree: {
      [WORKTREE_ID]: (session.tabsByWorktree[WORKTREE_ID] ?? []).filter((tab) => tab.id !== tabId)
    },
    unifiedTabs: {
      [WORKTREE_ID]: (session.unifiedTabs?.[WORKTREE_ID] ?? []).filter((tab) => tab.id !== tabId)
    },
    tabGroups: {
      [WORKTREE_ID]: (session.tabGroups?.[WORKTREE_ID] ?? []).map((group) => ({
        ...group,
        activeTabId: KEPT_TAB,
        tabOrder: group.tabOrder.filter((id) => id !== tabId)
      }))
    }
  } as WorkspaceSessionState
}

function createHarness(session: WorkspaceSessionState) {
  let persisted = session
  const repo = {
    id: REPO_ID,
    path: WORKTREE_PATH,
    displayName: 'closed-tab',
    badgeColor: '#000000',
    addedAt: 1
  }
  const store = {
    getRepos: () => [repo],
    getRepo: (id: string) => (id === REPO_ID ? repo : undefined),
    getAllWorktreeMeta: () => ({}),
    getWorktreeMeta: () => undefined,
    getSettings: () => ({ workspaceDir: '/tmp/workspaces' }),
    getProjects: () => [],
    getWorkspaceSession: () => persisted,
    // Why the real sanitizer: it is the store's rebase that restored the closed tab.
    setWorkspaceSession: (next: WorkspaceSessionState) => {
      persisted = sanitizeWorkspaceSessionTerminalRetirements(next, persisted)
    },
    flushOrThrow: vi.fn()
  }
  const closeTerminalTab = vi.fn(async () => {})
  const closeTerminal = vi.fn()
  const runtime = new OrcaRuntimeService(store as never)
  runtime.setNotifier({ closeTerminal, closeTerminalTab } as never)
  runtime.setPtyController({
    write: () => true,
    // Why false: the PTY died before the close, so there is nothing left to stop.
    kill: vi.fn(() => false),
    stopAndWait: vi.fn(async () => false),
    listProcesses: vi.fn(async () => []),
    getForegroundProcess: async () => null
  })
  runtime.attachWindow(1)
  return {
    runtime,
    store,
    closeTerminalTab,
    getSession: () => persisted,
    rendererWrite: (next: WorkspaceSessionState) => store.setWorkspaceSession(next)
  }
}

function syncGraph(runtime: OrcaRuntimeService, options: { split?: boolean } = {}) {
  runtime.syncWindowGraph(1, {
    tabs: [
      {
        tabId: CLOSED_TAB,
        worktreeId: WORKTREE_ID,
        title: 'Terminal',
        activeLeafId: CLOSED_LEAF,
        layout: options.split
          ? {
              type: 'split',
              direction: 'horizontal',
              first: { type: 'leaf', leafId: CLOSED_LEAF },
              second: { type: 'leaf', leafId: SPLIT_LEAF }
            }
          : { type: 'leaf', leafId: CLOSED_LEAF }
      },
      {
        tabId: KEPT_TAB,
        worktreeId: WORKTREE_ID,
        title: 'Terminal',
        activeLeafId: KEPT_LEAF,
        layout: { type: 'leaf', leafId: KEPT_LEAF }
      }
    ],
    leaves: [
      {
        tabId: CLOSED_TAB,
        worktreeId: WORKTREE_ID,
        leafId: CLOSED_LEAF,
        paneRuntimeId: 1,
        ptyId: DEAD_PTY
      },
      ...(options.split
        ? [
            {
              tabId: CLOSED_TAB,
              worktreeId: WORKTREE_ID,
              leafId: SPLIT_LEAF,
              paneRuntimeId: 2,
              ptyId: SPLIT_PTY
            }
          ]
        : []),
      {
        tabId: KEPT_TAB,
        worktreeId: WORKTREE_ID,
        leafId: KEPT_LEAF,
        paneRuntimeId: 3,
        ptyId: KEPT_PTY
      }
    ]
  })
}

async function handleOfLeaf(runtime: OrcaRuntimeService, leafId: string): Promise<string> {
  const { terminals } = await runtime.listTerminals(`id:${WORKTREE_ID}`)
  const terminal = terminals.find((candidate) => candidate.leafId === leafId)
  if (!terminal) {
    throw new Error(`no handle for ${leafId}`)
  }
  return terminal.handle
}

function expectClosedTabGone(session: WorkspaceSessionState): void {
  expect(session.tabsByWorktree[WORKTREE_ID]?.map((tab) => tab.id)).toEqual([KEPT_TAB])
  expect(session.unifiedTabs?.[WORKTREE_ID]?.map((tab) => tab.id)).toEqual([KEPT_TAB])
  expect(Object.keys(session.terminalLayoutsByTabId)).toEqual([KEPT_TAB])
  expect(Object.keys(session.terminalPtyIncarnationsByPaneKey ?? {})).toEqual([
    makePaneKey(KEPT_TAB, KEPT_LEAF)
  ])
}

describe('an explicitly closed tab whose PTY was already dead (ORCA-1783)', () => {
  it('stays closed after terminal close, the renderer write and a reload', async () => {
    const harness = createHarness(priorSession())
    syncGraph(harness.runtime)

    const closed = await harness.runtime.closeTerminal(
      await handleOfLeaf(harness.runtime, CLOSED_LEAF)
    )
    harness.rendererWrite(rendererWriteWithout(harness.getSession(), CLOSED_TAB))

    expect(closed).toMatchObject({ tabId: CLOSED_TAB, ptyKilled: false })
    // Why a fresh runtime: a reload reads only what the store persisted.
    const reloaded = createHarness(harness.getSession())
    expectClosedTabGone(reloaded.getSession())
  })

  it('stays closed after terminal close --tab', async () => {
    const harness = createHarness(priorSession())
    syncGraph(harness.runtime)

    await harness.runtime.closeTerminalTab(await handleOfLeaf(harness.runtime, CLOSED_LEAF))
    harness.rendererWrite(rendererWriteWithout(harness.getSession(), CLOSED_TAB))

    expectClosedTabGone(harness.getSession())
  })

  it('stays closed after the X, which reaches main as the closed tab retirement', () => {
    const harness = createHarness(priorSession())

    expect(harness.runtime.retireExplicitlyClosedTerminalTab(WORKTREE_ID, CLOSED_TAB)).toBe(true)
    harness.rendererWrite(rendererWriteWithout(harness.getSession(), CLOSED_TAB))

    expectClosedTabGone(harness.getSession())
    expect(harness.store.flushOrThrow).toHaveBeenCalled()
  })

  it('keeps a tab nobody closed when a renderer write drops it, as after a crash or quit', () => {
    const harness = createHarness(priorSession())

    harness.rendererWrite(rendererWriteWithout(harness.getSession(), CLOSED_TAB))

    expect(harness.getSession().tabsByWorktree[WORKTREE_ID]?.map((tab) => tab.id)).toEqual([
      CLOSED_TAB,
      KEPT_TAB
    ])
    expect(harness.getSession().terminalLayoutsByTabId[CLOSED_TAB]).toBeDefined()
  })

  it('keeps a sleeping tab nobody closed when another tab is closed', async () => {
    const session = priorSession()
    session.sleepingAgentSessionsByPaneKey = {
      [makePaneKey(KEPT_TAB, KEPT_LEAF)]: {
        paneKey: makePaneKey(KEPT_TAB, KEPT_LEAF),
        tabId: KEPT_TAB,
        worktreeId: WORKTREE_ID,
        agent: 'claude',
        providerSession: { key: 'session_id', id: 'kept-session' },
        prompt: '',
        state: 'done',
        capturedAt: 1,
        updatedAt: 1
      }
    }
    const harness = createHarness(session)
    syncGraph(harness.runtime)

    await harness.runtime.closeTerminal(await handleOfLeaf(harness.runtime, CLOSED_LEAF))
    harness.rendererWrite(
      rendererWriteWithout(rendererWriteWithout(harness.getSession(), CLOSED_TAB), KEPT_TAB)
    )

    expect(harness.getSession().tabsByWorktree[WORKTREE_ID]?.map((tab) => tab.id)).toEqual([
      KEPT_TAB
    ])
    expect(
      harness.getSession().sleepingAgentSessionsByPaneKey?.[makePaneKey(KEPT_TAB, KEPT_LEAF)]
    ).toBeDefined()
  })

  it('keeps the split sibling when one pane of the tab is closed', async () => {
    const harness = createHarness(priorSession({ split: true }))
    syncGraph(harness.runtime, { split: true })

    await harness.runtime.closeTerminal(await handleOfLeaf(harness.runtime, CLOSED_LEAF))

    expect(harness.closeTerminalTab).not.toHaveBeenCalled()
    expect(harness.getSession().tabsByWorktree[WORKTREE_ID]?.map((tab) => tab.id)).toEqual([
      CLOSED_TAB,
      KEPT_TAB
    ])
    expect(
      harness.getSession().terminalLayoutsByTabId[CLOSED_TAB]?.ptyIdsByLeafId?.[SPLIT_LEAF]
    ).toBe(SPLIT_PTY)
  })

  it('writes nothing for a tab its host partition does not list', () => {
    const harness = createHarness(priorSession())

    expect(harness.runtime.retireExplicitlyClosedTerminalTab(WORKTREE_ID, 'tab-unknown')).toBe(
      false
    )
    expect(harness.getSession().tabsByWorktree[WORKTREE_ID]).toHaveLength(2)
    expect(harness.store.flushOrThrow).not.toHaveBeenCalled()
  })
})
