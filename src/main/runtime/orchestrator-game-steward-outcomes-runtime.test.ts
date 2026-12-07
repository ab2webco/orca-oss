import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

const { record } = vi.hoisted(() => ({ record: vi.fn(async () => 0) }))
vi.mock('./orchestrator-game-steward-outcomes', () => ({
  recordGameStewardOutcomes: record
}))

const agentRow = (paneKey: string, parentPaneKey: string | null) => ({
  paneKey,
  parentPaneKey,
  state: 'working' as const,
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

const steward = {
  version: 1,
  session: 's1',
  ticket: 'ORCA-12',
  model: 'claude-opus-5-5',
  effort: 'high',
  phase: 'implement',
  plan: 'plan',
  standDown: null,
  pinned: { model: false, effort: false },
  stepsSeen: 4,
  decisions: []
}

describe("the lead's state read records its members' outcomes (ORCA-1605)", () => {
  it("passes the lead's members, with their stewards, to the lead's project log", async () => {
    const runtime = new OrcaRuntimeService(null)
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
      worktrees: [
        {
          worktreeId: 'wt-lead',
          branch: 'main',
          displayName: 'lead',
          agents: [agentRow('tab-1:lead', null)]
        },
        {
          worktreeId: 'wt-member',
          branch: 'feat/orca-12',
          displayName: 'member',
          agents: [agentRow('tab-4:member', 'tab-1:lead')]
        }
      ]
    } as never)
    const internals = runtime as unknown as {
      gameBoardProjectOf(args: unknown): Promise<{ key: string }>
      gameStewardLog: { append(...args: unknown[]): Promise<number> }
    }
    vi.spyOn(internals, 'gameBoardProjectOf').mockResolvedValue({
      key: 'repo:r1'
    })
    vi.spyOn(internals.gameStewardLog, 'append').mockResolvedValue(0)

    await runtime.getOrchestratorGameState({
      paneKey: 'tab-4:member',
      steward
    })
    expect(record).not.toHaveBeenCalled()
    await runtime.getOrchestratorGameState({ paneKey: 'tab-1:lead' })

    await vi.waitFor(() => expect(record).toHaveBeenCalledTimes(1))
    const [log, project, agents] = record.mock.calls[0] as unknown as [
      unknown,
      string,
      { paneKey: string; isMember?: boolean; steward?: { ticket: string } }[]
    ]
    expect(log).toBe(internals.gameStewardLog)
    expect(project).toBe('repo:r1')
    expect(agents.find((one) => one.paneKey === 'tab-4:member')).toMatchObject({
      isMember: true,
      steward: { ticket: 'ORCA-12' }
    })
  })
})
