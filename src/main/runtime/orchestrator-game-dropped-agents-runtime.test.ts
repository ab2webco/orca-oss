import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))

import { OrcaRuntimeService } from './orca-runtime'

userData.dir = mkdtempSync(join(tmpdir(), 'orca-dropped-runtime-'))
afterAll(() => rmSync(userData.dir, { recursive: true, force: true }))

const agentRow = (paneKey: string) => ({
  paneKey,
  parentPaneKey: null,
  state: 'idle' as const,
  agentType: 'claude',
  prompt: '',
  taskTitle: null,
  displayName: null,
  lastAssistantMessage: null,
  toolName: null,
  toolInput: null,
  interrupted: false,
  stateStartedAt: 0,
  updatedAt: 0
})

// Why members: worktree.ps lists one found session per worktree, but every member the lead launched there.
const memberRow = (paneKey: string) => ({ ...agentRow(paneKey), parentPaneKey: 'tab-1:lead' })

const HANDLES: Record<string, string> = { 'tab-1:lead': 'term_lead', 'tab-2:found': 'term_found' }

// Why the casts: these lookups are private, and real ones need live PTYs.
function runtimeWith(): OrcaRuntimeService {
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
    worktrees: [
      {
        worktreeId: 'wt-lead',
        repoId: 'repo-1',
        branch: 'main',
        displayName: 'lead',
        agents: [agentRow('tab-1:lead')]
      },
      {
        worktreeId: 'wt-914',
        repoId: 'repo-1',
        branch: 'fabolivark/orca-914',
        displayName: 'orca-914',
        agents: [agentRow('tab-2:found')]
      }
    ]
  } as never)
  const internals = runtime as unknown as {
    getResolvedWorktreeMap: () => Promise<Map<string, unknown>>
    getTerminalHandleForPaneKey: (paneKey: string) => string | null
  }
  vi.spyOn(internals, 'getResolvedWorktreeMap').mockResolvedValue(
    new Map([
      ['wt-lead', { id: 'wt-lead', repoId: 'repo-1', path: userData.dir, branch: 'main' }],
      ['wt-914', { id: 'wt-914', repoId: 'repo-1', path: userData.dir, branch: 'orca-914' }]
    ])
  )
  vi.spyOn(internals, 'getTerminalHandleForPaneKey').mockImplementation(
    (paneKey) => HANDLES[paneKey] ?? null
  )
  return runtime
}

const leadState = (runtime: OrcaRuntimeService) =>
  runtime.getOrchestratorGameState({ worktreeId: 'wt-lead', paneKey: 'tab-1:lead' })

const paneKeys = (agents: readonly { paneKey: string }[] | undefined) =>
  (agents ?? []).map((agent) => agent.paneKey)

describe('a lead drops an agent from its fleet, through the runtime (ORCA-943)', () => {
  it('hides it from the fleet, also after a restart, until it is restored', async () => {
    expect(paneKeys((await leadState(runtimeWith())).agents)).toContain('tab-2:found')
    const target = { worktreeId: 'wt-914', environmentId: null, name: 'orca-914', ticket: null }

    await runtimeWith().setGameAgentDropped({ worktreeId: 'wt-lead', agent: target, dropped: true })

    const restarted = await leadState(runtimeWith())
    expect(paneKeys(restarted.agents)).not.toContain('tab-2:found')
    expect(paneKeys(restarted.droppedAgents)).toEqual(['tab-2:found'])

    await runtimeWith().setGameAgentDropped({
      worktreeId: 'wt-lead',
      agent: target,
      dropped: false
    })

    const restored = await leadState(runtimeWith())
    expect(paneKeys(restored.agents)).toContain('tab-2:found')
    expect(restored.droppedAgents).toBeUndefined()
  })
})

// Why by pane key: a drop by worktree would also hide the sibling session that shares it (ORCA-1476).
describe('a lead removes one agent from its fleet, through the runtime (ORCA-1476)', () => {
  it('hides only that agent, also after a restart, and keeps its sibling in the same worktree', async () => {
    const withSibling = (): OrcaRuntimeService => {
      const runtime = runtimeWith()
      vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
        worktrees: [
          {
            worktreeId: 'wt-lead',
            repoId: 'repo-1',
            branch: 'main',
            displayName: 'lead',
            agents: [agentRow('tab-1:lead')]
          },
          {
            worktreeId: 'wt-914',
            repoId: 'repo-1',
            branch: 'fabolivark/orca-914',
            displayName: 'orca-914',
            agents: [memberRow('tab-2:found'), memberRow('tab-3:sibling')]
          }
        ]
      } as never)
      return runtime
    }
    expect(paneKeys((await leadState(withSibling())).agents)).toEqual(
      expect.arrayContaining(['tab-2:found', 'tab-3:sibling'])
    )

    const forgot = await withSibling().forgetGameAgent({
      worktreeId: 'wt-lead',
      agent: { paneKey: 'tab-2:found', name: 'orca-914' }
    })

    expect(forgot).toEqual({ forgotten: true, count: 1 })
    const restarted = await leadState(withSibling())
    expect(paneKeys(restarted.agents)).not.toContain('tab-2:found')
    expect(paneKeys(restarted.agents)).toContain('tab-3:sibling')
    expect(restarted.droppedAgents).toBeUndefined()
  })
})

// Why by session: a drop kept by worktree hid every session of that worktree or folder (ORCA-1485).
describe('a lead drops one session, through the runtime (ORCA-1485)', () => {
  const twoInOneWorktree = (): OrcaRuntimeService => {
    const runtime = runtimeWith()
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
      worktrees: [
        {
          worktreeId: 'wt-lead',
          repoId: 'repo-1',
          branch: 'main',
          displayName: 'lead',
          agents: [agentRow('tab-1:lead'), memberRow('tab-4:in-lead')]
        },
        {
          worktreeId: 'wt-914',
          repoId: 'repo-1',
          branch: 'fabolivark/orca-914',
          displayName: 'orca-914',
          agents: [memberRow('tab-5:one'), memberRow('tab-6:sibling')]
        }
      ]
    } as never)
    return runtime
  }
  const drop = (agent: Record<string, unknown>, dropped: boolean) =>
    twoInOneWorktree().setGameAgentDropped({
      worktreeId: 'wt-lead',
      agent: { environmentId: null, name: 'orca-914', ticket: null, ...agent } as never,
      dropped
    })

  it('hides only that session, also after a restart, and adopt brings back only it', async () => {
    await drop({ worktreeId: 'wt-914', sessions: ['tab-5:one'] }, true)

    const restarted = await leadState(twoInOneWorktree())
    expect(paneKeys(restarted.agents)).toContain('tab-6:sibling')
    expect(paneKeys(restarted.agents)).not.toContain('tab-5:one')
    expect(paneKeys(restarted.droppedAgents)).toEqual(['tab-5:one'])

    await drop({ worktreeId: 'wt-914', sessions: ['tab-5:one'] }, false)

    const restored = await leadState(twoInOneWorktree())
    expect(paneKeys(restored.agents)).toEqual(
      expect.arrayContaining(['tab-5:one', 'tab-6:sibling'])
    )
    expect(restored.droppedAgents).toBeUndefined()
  })

  it("drops a member in the lead's own worktree or folder, which has no worktree of its own", async () => {
    await drop({ worktreeId: 'wt-lead', sessions: ['tab-4:in-lead'] }, true)

    const state = await leadState(twoInOneWorktree())
    expect(paneKeys(state.agents)).toEqual(
      expect.arrayContaining(['tab-1:lead', 'tab-5:one', 'tab-6:sibling'])
    )
    expect(paneKeys(state.droppedAgents)).toEqual(['tab-4:in-lead'])
    await drop({ worktreeId: 'wt-lead', sessions: ['tab-4:in-lead'] }, false)
  })
})
