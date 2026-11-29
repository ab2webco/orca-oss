import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_OWNER_QUESTION_HANDLERS } from './orchestrator-game-owner-questions'
import { REPEATED_FLAG_SEPARATOR } from '../args'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'

const QUESTION = {
  id: 'oq_1',
  ticket: 'CIN-1',
  question: 'Ship the arcade in lab.111?',
  options: ['Yes', 'Wait'],
  context: 'PR #41',
  askedAt: '2026-10-29T10:00:00.000Z',
  answer: null
}

function fakeClient(result: unknown, fail = false) {
  const calls: [string, unknown][] = []
  const client = {
    call: async (method: string, params: unknown) => {
      calls.push([method, params])
      if (fail) {
        throw new RuntimeClientError('method_not_found', `Unknown method: ${method}`)
      }
      return { ok: true, result }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const run = (
  command: string,
  client: RuntimeClient,
  flags: [string, string | boolean][],
  json = true
) =>
  ORCHESTRATOR_GAME_OWNER_QUESTION_HANDLERS[command]({
    flags: new Map(flags),
    client,
    cwd: '/repo',
    json
  })

describe('orca game owner questions', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  it('asks with the ticket, every option and the context', async () => {
    const { client, calls } = fakeClient({ question: QUESTION })

    await run(
      'game ask-owner',
      client,
      [
        ['ticket', 'cin-1'],
        ['question', 'Ship the arcade in lab.111?'],
        ['option', `Yes${REPEATED_FLAG_SEPARATOR}Wait`],
        ['context', 'PR #41']
      ],
      false
    )

    expect(calls).toEqual([
      [
        'game.ownerAsk',
        {
          worktreeId: 'wt1',
          terminalHandle: 'term_lead',
          ticket: 'CIN-1',
          question: 'Ship the arcade in lab.111?',
          options: ['Yes', 'Wait'],
          context: 'PR #41'
        }
      ]
    ])
    expect(output.join('\n')).toContain('Asked the person oq_1 (CIN-1)')
  })

  // Why (ORCA-1490): one answer often authorizes several tickets' PRs.
  it('asks once for several tickets, keeping the first in ticket for an older host', async () => {
    const asked = { ...QUESTION, tickets: ['CIN-1', 'CIN-2', 'CIN-3'] }
    const { client, calls } = fakeClient({ question: asked })

    await run(
      'game ask-owner',
      client,
      [
        ['ticket', `cin-1${REPEATED_FLAG_SEPARATOR}CIN-2,cin-3${REPEATED_FLAG_SEPARATOR}CIN-1`],
        ['question', 'Merge all three?']
      ],
      false
    )

    expect(calls[0]).toEqual([
      'game.ownerAsk',
      {
        worktreeId: 'wt1',
        terminalHandle: 'term_lead',
        ticket: 'CIN-1',
        tickets: ['CIN-1', 'CIN-2', 'CIN-3'],
        question: 'Merge all three?'
      }
    ])
    expect(output.join('\n')).toContain('Asked the person oq_1 (CIN-1, CIN-2, CIN-3).')
  })

  it('says which tickets a host from before ORCA-1490 dropped', async () => {
    const { client } = fakeClient({ question: QUESTION })

    await run(
      'game ask-owner',
      client,
      [
        ['ticket', `CIN-1${REPEATED_FLAG_SEPARATOR}CIN-2`],
        ['question', 'Merge both?']
      ],
      false
    )

    expect(output.join('\n')).toContain(
      'This Orca host kept only CIN-1: update it so the members of CIN-2 can read this question.'
    )
  })

  it('refuses an ask without a question before calling Orca', async () => {
    const { client, calls } = fakeClient({})
    await expect(run('game ask-owner', client, [])).rejects.toThrow(/--question/)
    expect(calls).toEqual([])
  })

  it('lists open questions with their age and numbered options', async () => {
    const { client, calls } = fakeClient({ questions: [QUESTION], open: 1 })

    await run('game owner-questions', client, [['all', true]], false)

    expect(calls[0]).toEqual([
      'game.ownerQuestions',
      { worktreeId: 'wt1', terminalHandle: 'term_lead', all: true, withdrawn: true }
    ])
    const text = output.join('\n')
    expect(text).toContain('1 open question for the person')
    expect(text).toContain('oq_1 CIN-1 asked 2026-10-29T10:00:00.000Z: Ship the arcade in lab.111?')
    expect(text).toContain('  1) Yes  2) Wait')
    expect(text).toContain('  PR #41')
  })

  // Why (ORCA-942): an answer that never reached the lead must not hide behind the open count.
  it('lists the answers that had not reached the lead, and none from an older host', async () => {
    const answered = { ...QUESTION, answer: { text: 'Wait', at: '2026-10-29T10:05:00.000Z' } }
    const { client } = fakeClient({ questions: [], open: 0, undelivered: [answered] })

    await run('game owner-questions', client, [], false)

    expect(output.join('\n')).toBe(
      [
        '0 open questions for the person',
        '1 answer had not reached you; it is in your mail now:',
        'oq_1 CIN-1 asked 2026-10-29T10:00:00.000Z: Ship the arcade in lab.111?',
        '  1) Yes  2) Wait',
        '  PR #41',
        '  answered 2026-10-29T10:05:00.000Z: Wait'
      ].join('\n')
    )

    output = []
    const stuck = { ...answered, answer: { ...answered.answer, undelivered: true } }
    const held = fakeClient({ questions: [], open: 0, undelivered: [stuck, stuck] })
    await run('game owner-questions', held.client, [], false)
    expect(output[0]).toContain('2 answers could not reach your mail; act on them from here:')

    output = []
    await run('game owner-questions', fakeClient({ questions: [], open: 0 }).client, [], false)
    expect(output.join('\n')).toBe('0 open questions for the person')
  })

  it('answers by option number or with text, never both', async () => {
    const answered = { question: { ...QUESTION, answer: { text: 'Wait', at: 'x' } } }
    const { client, calls } = fakeClient({ ...answered, delivered: true, repeated: false })

    await run(
      'game answer-owner',
      client,
      [
        ['id', 'oq_1'],
        ['pick', '2']
      ],
      false
    )
    await run('game answer-owner', client, [
      ['id', 'oq_1'],
      ['answer', 'Later']
    ])
    await expect(
      run('game answer-owner', client, [
        ['id', 'oq_1'],
        ['pick', '2'],
        ['answer', 'x']
      ])
    ).rejects.toThrow(/either --pick <n> or --answer/)
    await expect(
      run('game answer-owner', client, [
        ['id', 'oq_1'],
        ['pick', 'two']
      ])
    ).rejects.toThrow(/--pick/)

    expect(calls.map(([, params]) => params)).toEqual([
      { worktreeId: 'wt1', terminalHandle: 'term_lead', id: 'oq_1', option: 2 },
      { worktreeId: 'wt1', terminalHandle: 'term_lead', id: 'oq_1', text: 'Later' }
    ])
    expect(output[0]).toContain('Answered oq_1: Wait. The lead was told.')
  })

  it("reads one question by id as a member, with the person's answer and where it came from", async () => {
    process.env.ORCA_GAME_ROLE = 'member'
    process.env.ORCA_TERMINAL_HANDLE = 'term_member'
    const answered = {
      ...QUESTION,
      answer: { text: 'Yes', at: '2026-10-29T10:05:00.000Z', via: 'phone' }
    }
    const { client, calls } = fakeClient({ question: answered })

    await run('game owner-question', client, [['id', 'oq_1']], false)
    await expect(run('game owner-question', client, [])).rejects.toThrow(/--id/)

    expect(calls).toEqual([
      [
        'game.ownerQuestion',
        { worktreeId: 'wt1', terminalHandle: 'term_member', role: 'member', id: 'oq_1' }
      ]
    ])
    expect(output[0]).toContain("answered 2026-10-29T10:05:00.000Z on the person's phone: Yes")
  })

  it('says a question read by id is not answered yet', async () => {
    const { client } = fakeClient({ question: QUESTION })
    await run('game owner-question', client, [['id', 'oq_1']], false)
    expect(output[0]).toContain('not answered yet')
  })

  it('withdraws a question by id with its reason, and says a repeat changed nothing', async () => {
    const withdrawn = {
      ...QUESTION,
      withdrawn: { at: '2026-10-29T11:00:00.000Z', by: 'lead', reason: 'Merged without it' }
    }
    const { client, calls } = fakeClient({ question: withdrawn, repeated: false })

    await run(
      'game withdraw-owner',
      client,
      [
        ['id', 'oq_1'],
        ['reason', 'Merged without it']
      ],
      false
    )

    expect(calls).toEqual([
      [
        'game.ownerWithdraw',
        { worktreeId: 'wt1', terminalHandle: 'term_lead', id: 'oq_1', reason: 'Merged without it' }
      ]
    ])
    expect(output[0]).toContain('Withdrew oq_1')
    const again = fakeClient({ question: withdrawn, repeated: true })
    await run('game withdraw-owner', again.client, [['id', 'oq_1']], false)
    expect(again.calls[0]?.[1]).toEqual({
      worktreeId: 'wt1',
      terminalHandle: 'term_lead',
      id: 'oq_1'
    })
    expect(output[1]).toContain('already withdrawn')
  })

  // Why (ORCA-1486): a member must not read a withdrawn question as one still waiting for its answer.
  it('says a withdrawn question read by id will not be answered', async () => {
    const withdrawn = {
      ...QUESTION,
      withdrawn: { at: '2026-10-29T11:00:00.000Z', by: 'lead', reason: 'Merged without it' }
    }
    const { client } = fakeClient({ question: withdrawn })
    await run('game owner-question', client, [['id', 'oq_1']], false)
    expect(output[0]).toContain('withdrawn by the lead 2026-10-29T11:00:00.000Z: Merged without it')
    expect(output[0]).toContain('it will not be answered: do not act on a relayed answer to it')
    expect(output[0]).not.toContain('not answered yet')
  })

  it('says the Orca host is too old instead of a bare RPC error', async () => {
    const { client } = fakeClient({}, true)
    await expect(run('game owner-questions', client, [])).rejects.toThrow(
      /does not keep game owner questions yet/
    )
  })
})
