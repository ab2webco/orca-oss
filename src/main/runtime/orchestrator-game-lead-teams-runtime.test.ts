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
import { RpcDispatcher } from './rpc/dispatcher'
import { ORCHESTRATOR_GAME_LEADS_METHODS } from './rpc/methods/orchestrator-game-leads'

userData.dir = mkdtempSync(join(tmpdir(), 'orca-lead-teams-runtime-'))
afterAll(() => rmSync(userData.dir, { recursive: true, force: true }))

const LEAD = 'tab-1:lead'
const row = (paneKey: string, parentPaneKey: string | null, state: 'working' | 'idle') => ({
  paneKey,
  parentPaneKey,
  state,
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

// Why the casts: these lookups are private, and real ones need live PTYs.
function runtimeWithMembersBesideTheLead(): OrcaRuntimeService {
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
    worktrees: [
      {
        worktreeId: 'wt-lead',
        repoId: 'repo-1',
        branch: 'main',
        displayName: 'api-pagos-demo',
        agents: [
          row(LEAD, null, 'idle'),
          row('tab-2:clara', LEAD, 'working'),
          row('tab-3:moss', LEAD, 'working')
        ]
      }
    ],
    totalCount: 1
  } as never)
  vi.spyOn(runtime, 'getGameLeads').mockReturnValue({
    list: async () => ({
      leads: [{ project: 'api-pagos-demo', handle: 'term_lead', since: 'x', paneKey: LEAD }]
    })
  } as never)
  const internals = runtime as unknown as {
    getResolvedWorktreeMap: () => Promise<Map<string, unknown>>
    getTerminalHandleForPaneKey: (paneKey: string) => string | null
  }
  vi.spyOn(internals, 'getResolvedWorktreeMap').mockResolvedValue(
    new Map([['wt-lead', { id: 'wt-lead', repoId: 'repo-1', path: userData.dir, branch: 'main' }]])
  )
  vi.spyOn(internals, 'getTerminalHandleForPaneKey').mockImplementation((paneKey) =>
    paneKey === LEAD ? 'term_lead' : null
  )
  return runtime
}

// ORCA-1783: api-pagos-demo's row read "Listo" with no count while its two members worked.
describe('game.leadTeams counts the members game.state lists, through the runtime', () => {
  it('counts members a lead dispatched in its own git worktree, as its game.state lists them', async () => {
    const runtime = runtimeWithMembersBesideTheLead()
    const state = await runtime.getOrchestratorGameState({ worktreeId: 'wt-lead', paneKey: LEAD })
    const listed = (state.agents ?? []).filter((agent) => agent.paneKey !== LEAD)
    expect(listed.map((agent) => agent.paneKey).sort()).toEqual(['tab-2:clara', 'tab-3:moss'])

    const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_LEADS_METHODS })
    const answer = await dispatcher.dispatch({
      id: 't',
      authToken: 'test',
      method: 'game.leadTeams'
    })

    expect(answer).toMatchObject({
      ok: true,
      result: { teams: [{ handle: 'term_lead', paneKey: LEAD, members: 2, working: 2 }] }
    })
  })
})
