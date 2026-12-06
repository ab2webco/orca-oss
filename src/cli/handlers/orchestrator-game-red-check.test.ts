import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeClient, stateWith } from './orchestrator-game-launch-test-fixtures'
import { ORCHESTRATOR_GAME_RED_CHECK_HANDLERS } from './orchestrator-game-red-check'
import type { RuntimeClient } from '../runtime-client'
import type { GameAgent } from '../../shared/orchestrator-game-state'

const PR_URL = 'https://github.com/o/r/pull/41'

const member: GameAgent = {
  paneKey: 'tab:author',
  displayName: 'Pip · CIN-12 Cartelera page',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_author',
  worktree: { id: 'repo1::/wt/cin-12', branch: 'refs/heads/ana/cin-12', displayName: 'CIN-12' },
  review: {
    provider: 'github',
    number: 41,
    title: 'fix: cartelera (CIN-12)',
    url: PR_URL,
    state: 'open',
    ci: 'success',
    headSha: 'a'.repeat(40)
  }
}

const RESULT = {
  url: PR_URL,
  runUrl: 'https://github.com/o/r/actions/runs/9',
  summary: { redOnBase: 1, tests: 3, flagged: false, enforced: true },
  proof: {
    version: 1,
    pr: 41,
    headSha: 'a'.repeat(40),
    mergeBase: 'b'.repeat(40),
    enforced: true,
    verdict: { ok: true, reason: 'At least one new or changed test fails on the base.' },
    flagged: false,
    tests: [{ path: 'a.test.ts', name: 'shows the page', head: 'pass', base: 'fail' }]
  }
}

const redCheck = (client: RuntimeClient, target: string) =>
  ORCHESTRATOR_GAME_RED_CHECK_HANDLERS['game red-check']({
    flags: new Map([['target', target]]),
    client,
    cwd: '/repo',
    json: false
  })

describe('orca game red-check', () => {
  let output: string[] = []
  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it("asks the lead's Orca for the PR a member's ticket names and prints its red tests", async () => {
    const state = stateWith({ role: 'lead', agents: [member] })
    const { client, calls } = fakeClient(state, null, { 'game.redCheck': RESULT })
    await redCheck(client, 'cin-12')
    expect(calls.find(([name]) => name === 'game.redCheck')?.[1]).toEqual({ url: PR_URL })
    expect(output.join('\n')).toContain(
      '1 of 3 test(s) fail on the base and pass on the head.\nCI verdict: At least one'
    )
    expect(output.join('\n')).toContain('  a.test.ts › shows the page')
  })

  it('takes a PR URL as it is, without reading the state', async () => {
    const { client, calls } = fakeClient(null, null, { 'game.redCheck': RESULT })
    await redCheck(client, PR_URL)
    expect(calls.map(([name]) => name)).toEqual(['game.redCheck'])
  })
})
