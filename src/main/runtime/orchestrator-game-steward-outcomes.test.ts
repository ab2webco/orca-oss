import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseGameMemberSteward } from '../../shared/orchestrator-game-member-steward'
import { parseRemoteMemberAgent } from '../../shared/orchestrator-game-remote-agent'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import { gameStewardReworksOf } from '../../shared/orchestrator-game-steward-outcome'
import { gameStewardRunsOf } from '../../shared/orchestrator-game-steward-runs'
import {
  remoteGameMembersOf,
  type RemoteGameMemberSource
} from './orchestrator-game-remote-members'
import { GameStewardLog } from './orchestrator-game-steward-log'
import { recordGameStewardOutcomes } from './orchestrator-game-steward-outcomes'

const PR = 'https://github.com/o/r/pull/9'
const [RED, FIX] = ['aaaaaaa1', 'bbbbbbb2']

const decision = (at: number, phase: string, model: string, effort: string) => ({
  at,
  moment: 'edit',
  phase,
  from: { model: 'claude-opus-5-5', effort: 'xhigh' },
  to: { model, effort },
  applied: true,
  source: 'default',
  why: 'w'
})

const stewardReport = {
  version: 1,
  session: 's-remote',
  ticket: 'ORCA-9',
  model: 'claude-sonnet-5-5',
  effort: 'low',
  phase: 'pr-ci',
  plan: 'plan',
  standDown: null,
  pinned: { model: false, effort: false },
  stepsSeen: 40,
  decisions: [
    decision(1, 'implement', 'claude-opus-5-5', 'high'),
    decision(2, 'pr-ci', 'claude-sonnet-5-5', 'low')
  ]
}

const hostedReview = (ciHistory: { headSha: string; ci: 'failure' | 'success' }[]) => ({
  provider: 'github' as const,
  number: 9,
  title: 'feat',
  url: PR,
  state: 'open' as const,
  status: 'success' as const,
  headSha: ciHistory.at(-1)?.headSha,
  ciHistory,
  commentCount: 0,
  reopenCount: 0
})

const source: RemoteGameMemberSource = {
  dispatchId: 'ctx_9',
  taskTitle: 'ORCA-9',
  hostName: 'imac',
  environmentId: 'env_imac',
  remoteTerminalHandle: 'term_9',
  remoteWorktreeId: 'repo::/home/me/orca-9',
  stage: 'agent_started',
  lastActivityAt: '2026-12-07T10:00:00.000Z',
  createdAt: '2026-12-07 09:00:00',
  finished: false,
  ticketDone: false,
  earlierLead: false,
  launch: null
}

// The member as the lead's Orca builds it from what the paired host relays on federationShow.
async function pairedMember(
  ciHistory: { headSha: string; ci: 'failure' | 'success' }[]
): Promise<GameAgent> {
  const relayed = JSON.parse(
    JSON.stringify({
      state: 'working',
      agentType: 'claude',
      updatedAt: 5,
      steward: stewardReport
    })
  ) as unknown
  const [member] = await remoteGameMembersOf([source], {
    showOf: async () => ({
      branch: 'orca-9',
      title: null,
      liveness: 'running',
      agent: parseRemoteMemberAgent(relayed)
    }),
    reviewOf: async () => hostedReview(ciHistory)
  })
  return member!
}

describe('recordGameStewardOutcomes (ORCA-1605)', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'steward-outcomes-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  // Why: a paired host's member logs its decisions on that host, which the lead's report never reads.
  it("keeps a paired host's member's decisions and PR outcome in the lead host's log", async () => {
    const log = new GameStewardLog(() => dir)
    await recordGameStewardOutcomes(log, 'repo:lead', [await pairedMember([])], 3)
    const red = await pairedMember([{ headSha: RED, ci: 'failure' }])
    await recordGameStewardOutcomes(log, 'repo:lead', [red], 4)

    const decisions = await log.read('repo:lead', 'ORCA-9')
    const outcomes = await log.outcomes('repo:lead', 'ORCA-9')
    expect(decisions.map((one) => [one.session, one.at])).toEqual([
      ['s-remote', 1],
      ['s-remote', 2]
    ])
    expect(outcomes.map((one) => [one.at, one.redHeads])).toEqual([
      [3, []],
      [4, [RED]]
    ])
    const runs = gameStewardRunsOf(decisions, gameStewardReworksOf(outcomes))
    expect(runs.map((run) => [run.phase, run.lowered.model, run.reworks.length])).toEqual([
      ['implement', false, 1],
      ['pr-ci', true, 1]
    ])
  })

  it('writes nothing again while the PR and decisions stay the same', async () => {
    const log = new GameStewardLog(() => dir)
    const member = await pairedMember([{ headSha: FIX, ci: 'success' }])
    expect(await recordGameStewardOutcomes(log, 'repo:lead', [member], 1)).toBe(3)
    expect(await recordGameStewardOutcomes(log, 'repo:lead', [member], 2)).toBe(0)
  })

  // Why: a member on this host already logs its own decisions on its state poll.
  it("keeps only a local member's outcome, and skips a pane with no steward ticket", async () => {
    const log = new GameStewardLog(() => dir)
    const paired = await pairedMember([])
    const steward = parseGameMemberSteward(stewardReport) ?? undefined
    const local: GameAgent = {
      ...paired,
      paneKey: 'pane-1',
      remote: undefined,
      steward
    }
    const lead: GameAgent = {
      ...paired,
      paneKey: 'lead',
      isMember: false,
      isLeader: true
    }
    const noTicket: GameAgent = {
      ...local,
      steward: steward && { ...steward, ticket: null }
    }
    expect(await recordGameStewardOutcomes(log, 'repo:lead', [local, lead, noTicket], 1)).toBe(1)
    expect(await log.read('repo:lead', 'ORCA-9')).toEqual([])
    expect(await log.outcomes('repo:lead', 'ORCA-9')).toHaveLength(1)
  })
})
