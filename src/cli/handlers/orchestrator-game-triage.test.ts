import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TODO_ITEM, fakeClient, stateWith } from './orchestrator-game-launch-test-fixtures'
import { gameTriageHandlers } from './orchestrator-game-triage'
import type { RuntimeClient } from '../runtime-client'
import type { GameAgent } from '../../shared/orchestrator-game-state'

const PR_URL = 'https://github.com/koombea/cineco/pull/41'
const HEAD = 'a1b2c3d4e5f6a7b8'
const COUNTS = { actOn: 1, consider: 1, noted: 0, dismissed: 0 }

const author: GameAgent = {
  paneKey: 'tab:author',
  displayName: 'Pip · CIN-12 Cartelera page',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  worktree: { id: 'repo1::/wt/cin-12', branch: 'refs/heads/ana/cin-12', displayName: 'CIN-12' },
  review: {
    provider: 'github',
    number: 41,
    title: 'feat: cartelera (CIN-12)',
    url: PR_URL,
    state: 'open',
    ci: 'success',
    headSha: HEAD,
    gate: 'findings'
  }
}

const leadState = (provider = 'plane') =>
  stateWith({
    role: 'lead',
    agents: [author],
    project: { reviews: null, todo: { provider, total: 1, url: null, items: [TODO_ITEM] } }
  })

const reject = (id: string) => ({ id, decision: 'reject', reason: 'the clock is always UTC here' })

// Why the runtime's record is echoed: the CLI reads whether the triage settles from it.
const runtimeWith = (findings: unknown[], provider = 'plane') =>
  fakeClient(
    leadState(provider),
    { id: 'run_1' },
    {
      'game.reviewTriage': {
        record: {
          url: PR_URL,
          headSha: HEAD,
          dispatchId: 'ctx_codex',
          startedAt: 'x',
          reviewer: 'codex',
          verdict: 'findings',
          counts: COUNTS,
          triage: { at: 'y', findings }
        }
      },
      'plane.getWorkItem': { id: 'wi_12', project: { id: 'proj_1', identifier: 'CIN' } },
      'plane.addWorkItemComment': { ok: true }
    }
  )

const triage = (client: RuntimeClient, file: unknown, target = 'CIN-12') =>
  gameTriageHandlers(async () => JSON.stringify(file))['game triage']({
    flags: new Map([
      ['target', target],
      ['file', 'triage.json']
    ]),
    client,
    cwd: '/repo',
    json: true
  })

const paramsOf = (calls: [string, unknown][], method: string) =>
  calls.find(([name]) => name === method)?.[1] as Record<string, unknown> | undefined

describe('orca game triage (ORCA-1600)', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'repo1::/repo'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  it('records each decision at the PR head and posts the triage on the ticket', async () => {
    const findings = [reject('F1'), { id: 'F2', decision: 'defer', reason: 'ORCA-1701 tracks it' }]
    const { client, calls } = runtimeWith(findings)

    await triage(client, { headSha: HEAD.slice(0, 8), findings })

    expect(paramsOf(calls, 'game.reviewTriage')).toEqual({ url: PR_URL, headSha: HEAD, findings })
    expect(paramsOf(calls, 'plane.addWorkItemComment')).toMatchObject({
      workItemId: 'wi_12',
      projectId: 'proj_1',
      body: [
        'Codex review triage of PR #41 at a1b2c3d4e5: 0 accept, 1 reject, 1 defer. It holds for a1b2c3d4e5 only; a later push needs a new review.',
        '',
        '- F1 reject: the clock is always UTC here',
        '- F2 defer: ORCA-1701 tracks it'
      ].join('\n')
    })
    expect(JSON.parse(output.join('\n')).result).toEqual({
      triage: { url: PR_URL, number: 41, headSha: HEAD, findings, settles: true },
      recorded: true
    })
  })

  it('says an accepted finding still holds the PR until the author fixes it and pushes', async () => {
    const findings = [{ id: 'F1', decision: 'accept', reason: 'real off-by-one' }, reject('F2')]
    const { client } = runtimeWith(findings)

    await triage(client, { findings })

    expect(JSON.parse(output.join('\n')).result.triage.settles).toBe(false)
  })

  it('refuses a triage for an older head before anything is recorded', async () => {
    const { client, calls } = runtimeWith([])

    await expect(
      triage(client, { headSha: 'ffff0000aaaa', findings: [reject('F1')] })
    ).rejects.toThrow(
      'The triage is for ffff0000aaaa, but PR #41 is at a1b2c3d4e5f6a7b8 now; review the new head with game review 41 --codex.'
    )
    expect(paramsOf(calls, 'game.reviewTriage')).toBeUndefined()
    expect(paramsOf(calls, 'plane.addWorkItemComment')).toBeUndefined()
  })

  it('refuses a finding without a reason, naming the file', async () => {
    const { client, calls } = runtimeWith([])

    await expect(triage(client, { findings: [{ id: 'F1', decision: 'reject' }] })).rejects.toThrow(
      'triage.json: findings[0].reason must say why'
    )
    expect(paramsOf(calls, 'game.reviewTriage')).toBeUndefined()
  })

  it('records the triage but says so when the tracker is not Plane', async () => {
    const findings = [reject('F1'), reject('F2')]
    const { client, calls } = runtimeWith(findings, 'jira')

    await triage(client, { findings })

    expect(paramsOf(calls, 'game.reviewTriage')).toBeDefined()
    expect(paramsOf(calls, 'plane.addWorkItemComment')).toBeUndefined()
    expect(JSON.parse(output.join('\n')).result.recorded).toBe(false)
  })
})
