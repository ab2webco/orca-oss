import { describe, expect, it } from 'vitest'
import { getDefaultWorkspaceSession } from '../../shared/constants'
import { makePaneKey } from '../../shared/stable-pane-id'
import type { WorkspaceSessionState } from '../../shared/workspace-session-state-types'
import { OrcaRuntimeService } from './orca-runtime'

const REPO_ID = 'repo-reload-rebind'
const WORKTREE_PATH = '/tmp/reload-rebind'
const WORKTREE_ID = `${REPO_ID}::${WORKTREE_PATH}`
const TAB_ID = 'tab-reload-rebind'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const PTY_ID = 'pty-reload-rebind'
const NEW_PTY_ID = 'pty-reload-rebind-respawned'
const INCARNATION_ID = '22222222-2222-4222-8222-222222222222'

function makeSession(): WorkspaceSessionState {
  return {
    ...getDefaultWorkspaceSession(),
    tabsByWorktree: {
      [WORKTREE_ID]: [
        {
          id: TAB_ID,
          ptyId: PTY_ID,
          worktreeId: WORKTREE_ID,
          title: 'Lead',
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    },
    terminalLayoutsByTabId: {
      [TAB_ID]: {
        root: { type: 'leaf', leafId: LEAF_ID },
        activeLeafId: LEAF_ID,
        expandedLeafId: null,
        ptyIdsByLeafId: { [LEAF_ID]: PTY_ID }
      }
    },
    terminalPtyIncarnationsByPaneKey: { [makePaneKey(TAB_ID, LEAF_ID)]: INCARNATION_ID }
  }
}

async function createLead() {
  const repo = {
    id: REPO_ID,
    path: WORKTREE_PATH,
    displayName: 'reload-rebind',
    badgeColor: '#000000',
    addedAt: 1
  }
  let session = makeSession()
  const store = {
    getRepos: () => [repo],
    getRepo: (id: string) => (id === REPO_ID ? repo : undefined),
    getAllWorktreeMeta: () => ({}),
    getWorktreeMeta: () => undefined,
    getSettings: () => ({ workspaceDir: '/tmp/workspaces' }),
    getProjects: () => [],
    getWorkspaceSession: () => session,
    setWorkspaceSession: (next: WorkspaceSessionState) => {
      session = next
    }
  }
  const runtime = new OrcaRuntimeService(store as never)
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    stopAndWait: async () => false,
    listProcesses: async () => [
      { id: PTY_ID, incarnationId: INCARNATION_ID, cwd: WORKTREE_PATH, title: 'Lead' }
    ],
    getForegroundProcess: async () => null
  })
  runtime.attachWindow(1)
  /** The lead's tab as the renderer publishes it; `ptyId` null while its pane reattaches. */
  const syncLeaf = (ptyId: string | null) =>
    runtime.syncWindowGraph(1, {
      tabs: [
        {
          tabId: TAB_ID,
          worktreeId: WORKTREE_ID,
          title: 'Lead',
          activeLeafId: LEAF_ID,
          layout: { type: 'leaf', leafId: LEAF_ID }
        }
      ],
      leaves: [{ tabId: TAB_ID, worktreeId: WORKTREE_ID, leafId: LEAF_ID, paneRuntimeId: 1, ptyId }]
    })
  syncLeaf(PTY_ID)
  const [{ handle }] = (await runtime.listTerminals(`id:${WORKTREE_ID}`)).terminals
  await runtime.getGameLeads().register({ terminalHandle: handle, project: 'e2e', label: 'Alfred' })
  const listedLeads = async () =>
    (await runtime.getGameLeads().list()).leads.map((lead) => lead.handle)
  return { runtime, handle, syncLeaf, listedLeads }
}

// ORCA-1751: a slow window republishes the lead's pane with no PTY over several syncs after a reload.
describe('a renderer reload while a pane waits for its PTY', () => {
  it('keeps the lead listed under its handle until the pane rebinds its PTY', async () => {
    const { runtime, handle, syncLeaf, listedLeads } = await createLead()
    expect(await listedLeads()).toEqual([handle])

    runtime.markRendererReloading(1)
    syncLeaf(null)
    syncLeaf(null)
    expect(await listedLeads()).toEqual([handle])

    syncLeaf(PTY_ID)
    const [after] = (await runtime.listTerminals(`id:${WORKTREE_ID}`)).terminals
    expect(after.handle).toBe(handle)
    expect(await listedLeads()).toEqual([handle])
    await expect(runtime.readTerminal(handle)).resolves.toMatchObject({ status: 'running' })
  })

  it('keeps the handle when an empty graph comes first', async () => {
    const { runtime, handle, syncLeaf, listedLeads } = await createLead()

    runtime.markRendererReloading(1)
    runtime.syncWindowGraph(1, { tabs: [], leaves: [] })
    syncLeaf(null)
    expect(await listedLeads()).toEqual([handle])

    syncLeaf(PTY_ID)
    expect(await listedLeads()).toEqual([handle])
  })

  it('stops keeping the PTY once the renderer has rebound it, so a later empty leaf is real', async () => {
    const { runtime, handle, syncLeaf, listedLeads } = await createLead()

    runtime.markRendererReloading(1)
    syncLeaf(null)
    syncLeaf(PTY_ID)
    syncLeaf(null)

    expect(await listedLeads()).toEqual([])
    await expect(runtime.readTerminal(handle)).rejects.toThrow('terminal_handle_stale')
  })

  it('does not keep a PTY that exited while the pane waited for it', async () => {
    const { runtime, handle, syncLeaf, listedLeads } = await createLead()

    runtime.markRendererReloading(1)
    syncLeaf(null)
    runtime.onPtyExit(PTY_ID, 0)
    syncLeaf(null)

    expect(await listedLeads()).toEqual([])
    await expect(runtime.readTerminal(handle)).rejects.toThrow('terminal_handle_stale')
  })

  it('follows the pane to a new PTY the renderer spawned instead', async () => {
    const { runtime, handle, syncLeaf } = await createLead()

    runtime.markRendererReloading(1)
    syncLeaf(null)
    syncLeaf(NEW_PTY_ID)

    const [after] = (await runtime.listTerminals(`id:${WORKTREE_ID}`)).terminals
    expect(after.ptyId).toBe(NEW_PTY_ID)
    expect(after.handle).not.toBe(handle)
  })
})
