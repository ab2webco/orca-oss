import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeWorktreeAgentRow, RuntimeWorktreePsSummary } from '../../shared/runtime-types'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import { OrchestrationDb } from './orchestration/db'
import {
  listedRemoteWorktreesOf,
  remoteFoundSessionsOf,
  remoteMemberDispatchIdsOf
} from './orchestrator-game-remote-found'

const AUTHOR_PANE = 'tab_a:11111111-1111-4111-8111-111111111111'
const REVIEWER_PANE = 'tab_r:22222222-2222-4222-8222-222222222222'

const agentRow = (overrides: Partial<RuntimeWorktreeAgentRow>): RuntimeWorktreeAgentRow => ({
  paneKey: AUTHOR_PANE,
  parentPaneKey: null,
  state: 'working',
  agentType: 'claude',
  prompt: '',
  taskTitle: null,
  displayName: null,
  lastAssistantMessage: null,
  toolName: null,
  toolInput: null,
  interrupted: false,
  stateStartedAt: 1_000,
  updatedAt: 2_000,
  ...overrides
})

const worktree = (id: string, agents: RuntimeWorktreeAgentRow[]): RuntimeWorktreePsSummary =>
  ({
    worktreeId: id,
    repoId: 'm1-repo',
    repo: 'orca-oss',
    path: `/Users/m1/orca/workspaces/orca-oss/${id}`,
    branch: '',
    isArchived: false,
    isMainWorktree: false,
    displayName: id,
    agents
  }) as RuntimeWorktreePsSummary

const remoteMember = (dispatchId: string, extra: Partial<GameAgent> = {}): GameAgent =>
  ({
    paneKey: `remote:${dispatchId}`,
    displayName: 'ORCA-1337',
    state: 'working',
    isLeader: false,
    isMember: true,
    remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true },
    ...extra
  }) as GameAgent

const foundOn = (worktrees: RuntimeWorktreePsSummary[], agents: GameAgent[]): GameAgent[] => {
  const hosts = [{ environmentId: 'env_m1', host: 'm1', worktrees, readAt: 0, answering: true }]
  return remoteFoundSessionsOf(hosts, {
    repoName: 'orca-oss',
    listed: listedRemoteWorktreesOf(agents, [], hosts),
    dispatches: remoteMemberDispatchIdsOf(agents)
  })
}

// Why: a reviewer on a member's ticket showed as 'found on m1' beside its launched row (ORCA-1337).
describe("a lead's own member on a paired host is never also a found row (ORCA-1513)", () => {
  it('leaves out the pane of a reviewer whose start the host has not confirmed yet', () => {
    const author = remoteMember('ctx_author', {
      worktree: { id: 'orca-1337', branch: 'fabolivark/orca-1337', displayName: 'orca-1337' }
    })
    // Why no worktree: the home writes the host worktree only from the start receipt.
    const reviewer = remoteMember('ctx_reviewer')

    const found = foundOn(
      [
        worktree('orca-1337', [agentRow({ homeDispatchId: 'ctx_author' })]),
        worktree('orca-1337-review', [
          agentRow({ paneKey: REVIEWER_PANE, homeDispatchId: 'ctx_reviewer' })
        ])
      ],
      [author, reviewer]
    )

    expect(found).toEqual([])
  })

  it("still finds a pane another home's Dispatch placed, and one from an older host", () => {
    const found = foundOn(
      [
        worktree('orca-1400', [agentRow({ homeDispatchId: 'ctx_other_home' })]),
        worktree('orca-1401', [agentRow({ paneKey: REVIEWER_PANE })])
      ],
      [remoteMember('ctx_author')]
    )

    expect(found.map((one) => one.worktree?.id)).toEqual(['orca-1400', 'orca-1401'])
  })
})

describe("a paired host's map of the panes its homes placed (ORCA-1513)", () => {
  const databases: OrchestrationDb[] = []

  afterEach(() => {
    for (const database of databases) {
      database.close()
    }
    databases.length = 0
  })

  function attach(db: OrchestrationDb, dispatchId: string, paneKey: string): void {
    db.createRemoteDispatchAttachment({
      dispatchId,
      taskId: `task_${dispatchId}`,
      homePeerFingerprint: 'fp_home',
      protocolVersion: 2,
      runtimeEpoch: 'epoch-1',
      mutationReceipt: {
        callerFingerprint: 'fp_home',
        requestId: `attach-${dispatchId}`,
        method: 'orchestration.federationAttachStart',
        payloadHash: `payload-${dispatchId}`
      }
    })
    db.prepareRemoteAttachmentAuthority({
      dispatchId,
      paneKey,
      processIncarnation: `proc-${dispatchId}`,
      worktreeId: `repo::${dispatchId}`,
      terminalHandle: `term_${dispatchId}`,
      setupState: 'not_applicable',
      effects: []
    })
  }

  it('holds a member still starting and a ready one, and drops one whose start failed', () => {
    const db = new OrchestrationDb(':memory:')
    databases.push(db)
    attach(db, 'ctx_starting', REVIEWER_PANE)
    attach(db, 'ctx_ready', AUTHOR_PANE)
    db.markRemoteAttachmentReady('ctx_ready')
    attach(db, 'ctx_failed', 'tab_x:33333333-3333-4333-8333-333333333333')
    db.failRemoteAttachment('ctx_failed', 'agent_readiness', 'agent never answered', false)

    expect(db.liveRemoteDispatchIdsByPaneKey()).toEqual(
      new Map([
        [REVIEWER_PANE, 'ctx_starting'],
        [AUTHOR_PANE, 'ctx_ready']
      ])
    )
  })
})
