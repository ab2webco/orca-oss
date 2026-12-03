import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_HANDOFF_HANDLERS, gameHandoffOf } from './orchestrator-game-handoff'
import { LEAD, fakeClient, member, stateWith } from './orchestrator-game-fleet-test-fixtures'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'

const openPr = (number: number) => ({
  provider: 'github',
  number,
  title: 'x',
  url: `https://github.com/o/r/pull/${number}`,
  state: 'open',
  ci: 'failure'
})

// Why this shape: a lead past its compactions hands over a member whose only work is a local branch.
const leadState = () =>
  stateWith({
    role: 'lead',
    agents: [
      LEAD,
      member({
        paneKey: 'p-unpushed',
        displayName: 'ORCA-7 implement',
        state: 'working',
        terminalHandle: 'term_7',
        worktree: { id: 'repo::/w/orca-7', branch: 'refs/heads/fab/orca-7', displayName: 'orca-7' }
      }),
      member({
        paneKey: 'remote:env-imac:tab-8:leaf',
        displayName: 'ORCA-8 implement',
        state: 'idle',
        terminalHandle: 'term_8',
        review: openPr(42),
        worktree: { id: 'repo::/w/orca-8', branch: 'fab/orca-8', displayName: 'orca-8' },
        remote: { host: 'imac', environmentId: 'env-imac', stateKnown: true }
      })
    ],
    project: {
      reviews: {
        provider: 'github',
        total: 2,
        url: 'https://github.com/o/r/pulls',
        items: [{ id: '#40', title: 'Release notes', url: 'https://github.com/o/r/pull/40' }]
      },
      todo: null,
      queue: {
        provider: 'github',
        entries: [
          {
            id: 'q1',
            title: 'x',
            url: 'https://github.com/o/r/pull/40',
            position: 1,
            state: 'checks',
            since: null
          }
        ]
      }
    },
    lead: { autostart: false, cap: 4, agent: 'claude', rules: 'Never merge on a Friday.' }
  })

const question = {
  id: 'oq_3',
  ticket: 'ORCA-8',
  question: 'Ship #42 before the release?',
  options: [],
  context: null,
  askedAt: '2026-12-03T09:00:00Z',
  answer: null
}

const trail = {
  followUps: [],
  decisions: [
    {
      id: 'dec_1',
      at: '2026-12-03T08:00:00.000Z',
      ticket: 'ORCA-7',
      decision: 'Split into 2 PRs',
      why: null,
      evidence: null,
      followUp: null
    }
  ],
  total: 1
}

const run = (client: RuntimeClient, json = false) =>
  ORCHESTRATOR_GAME_HANDOFF_HANDLERS['game handoff']({
    flags: new Map(),
    client,
    cwd: '/repo',
    json
  })

describe('orca game handoff (ORCA-1338)', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
    delete process.env.ORCA_GAME_ROLE
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-03T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  it('names a member with an unpushed branch and no PR, with its host and handle, from state alone', async () => {
    const { client, calls } = fakeClient(leadState(), {
      'game.ownerQuestions': { questions: [question], open: 1, undelivered: [] },
      'game.decisions': trail,
      'game.handoffSave': { path: '/data/orchestrator-game-handoffs/abc.handoff.md', at: 'x' }
    })

    await run(client)

    const lines = output.join('\n').split('\n')
    expect(lines).toContain(
      '- ORCA-7 on the lead’s Orca, handle term_7, branch fab/orca-7: working; no PR yet, so its commits may exist only in its worktree; next: wait'
    )
    expect(lines.find((line) => line.startsWith('- ORCA-8 '))).toMatch(
      /^- ORCA-8 on imac, handle term_8, branch fab\/orca-8: \w+; PR #42 open; next: /
    )
    expect(lines).toEqual(
      expect.arrayContaining([
        '# Lead handoff: repo',
        "Written 2026-12-03T12:00:00.000Z by lead term_lead from Orca's state: the fleet, PRs, owner questions and the decision trail.",
        '## Open PRs (3)',
        '- #40 Release notes; merge queue #1 (checks); https://github.com/o/r/pull/40',
        '- 1 more: https://github.com/o/r/pulls',
        '- #42 ORCA-8: CI failure; https://github.com/o/r/pull/42',
        '- you wait on the person: oq_3 ORCA-8 Ship #42 before the release? (asked 2026-12-03T09:00:00Z)',
        '## Standing project rules (orca.yaml)',
        'Never merge on a Friday.',
        '- 2026-12-03T08:00 dec_1 ORCA-7: Split into 2 PRs',
        'Saved on the Orca host: /data/orchestrator-game-handoffs/abc.handoff.md'
      ])
    )
    const save = calls.find(([method]) => method === 'game.handoffSave')?.[1] as {
      worktreeId: string
      terminalHandle: string
      text: string
    }
    expect(save).toMatchObject({ worktreeId: 'wt1', terminalHandle: 'term_lead' })
    expect(save.text).toContain('ORCA-7 on the lead’s Orca, handle term_7, branch fab/orca-7')
    expect(save.text).not.toContain('Saved on the Orca host')
  })

  it('a member is refused and writes nothing', async () => {
    process.env.ORCA_GAME_ROLE = 'member'
    const { client, calls } = fakeClient({ ...leadState(), role: 'member' })

    await expect(run(client)).rejects.toThrow('A member writes no handoff')
    expect(calls.map(([method]) => method)).toEqual(['game.state'])
  })

  it('fails when the host refuses the save, instead of calling it an older Orca', async () => {
    const { client } = fakeClient(leadState(), {
      'game.ownerQuestions': { questions: [] },
      'game.decisions': trail
    })
    const refusing = {
      call: async (method: string, params: unknown) => {
        if (method === 'game.handoffSave') {
          throw new RuntimeClientError('runtime_error', "The project's lead is term_real_lead")
        }
        return client.call(method, params as never)
      }
    } as unknown as RuntimeClient

    await expect(run(refusing)).rejects.toThrow("The project's lead is term_real_lead")
    expect(output.join('\n')).not.toContain('Not saved')
  })

  it('an Orca without the handoff store still prints it, and says it was not saved', async () => {
    const client = {
      call: async (method: string) => {
        if (method === 'game.handoffSave' || method === 'game.decisions') {
          throw new RuntimeClientError('method_not_found', `Unknown method: ${method}`)
        }
        if (method === 'game.ownerQuestions') {
          return { ok: true, result: { questions: [] } }
        }
        return { ok: true, result: leadState() }
      }
    } as unknown as RuntimeClient

    await run(client, true)

    const result = JSON.parse(output.join('')).result
    expect(result.path).toBeNull()
    expect(result.unread).toEqual(['decisions'])
    expect(
      result.members.map((one: { ticket: string; pr: string | null }) => [one.ticket, one.pr])
    ).toEqual([
      ['ORCA-7', null],
      ['ORCA-8', '#42 open']
    ])
  })

  it('names the caller as the lead when the state has no lead row yet, as on a lead pane before its first hook', () => {
    const noLeadRow = { ...leadState(), agents: leadState().agents.filter((one) => !one.isLeader) }

    expect(gameHandoffOf(noLeadRow as never, null, null, 0, 'term_caller').lead).toBe('term_caller')
    expect(gameHandoffOf(leadState() as never, null, null, 0, 'term_caller').lead).toBe('term_lead')
  })
})
