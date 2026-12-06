import { describe, expect, it } from 'vitest'
import { readTicket, unfinishedPlans } from './release-check-plane.mjs'

const PLAN = 'ORCA-1 plan\nP1 the store\nP2 the CLI\nP3 the panel'

function issue({ state = 'In Progress', group = 'started', description = '', comments = [] }) {
  return JSON.stringify({
    ok: true,
    result: { workItem: { state: { name: state, group }, description }, comments }
  })
}

/** A fake `orca` that answers `plane issue <id>` from `tickets` and records each call. */
function fakeOrca(tickets) {
  const calls = []
  const runOrca = async (args) => {
    calls.push(args[2])
    const answer = tickets[args[2]]
    if (answer instanceof Error) {
      throw answer
    }
    return typeof answer === 'function' ? answer() : answer
  }
  return { calls, runOrca }
}

const noSleep = async () => {}

describe('readTicket', () => {
  it('returns the comments newest first, then the description', async () => {
    const { runOrca } = fakeOrca({
      'ORCA-1': issue({
        description: 'desc',
        comments: [
          { body: 'old', createdAt: '2026-12-01T10:00:00Z' },
          { body: 'new', createdAt: '2026-12-02T10:00:00Z' }
        ]
      })
    })
    expect(await readTicket('ORCA-1', runOrca, noSleep)).toEqual({
      state: { name: 'In Progress', group: 'started' },
      updatedAt: null,
      texts: ['new', 'old', 'desc']
    })
  })

  it('retries a dropped call and reports the error once retries run out', async () => {
    let attempt = 0
    const flaky = () => {
      attempt += 1
      if (attempt < 3) {
        throw new Error('runtime closed the connection')
      }
      return issue({})
    }
    const { calls, runOrca } = fakeOrca({ 'ORCA-1': flaky, 'ORCA-2': new Error('not found') })
    expect((await readTicket('ORCA-1', runOrca, noSleep)).texts).toEqual([''])
    expect(await readTicket('ORCA-2', runOrca, noSleep)).toEqual({ error: 'not found' })
    expect(calls.filter((id) => id === 'ORCA-2')).toHaveLength(3)
  })
})

describe('unfinishedPlans', () => {
  it('lists open parts and parts whose ticket is not done, and skips finished plans', async () => {
    const { runOrca } = fakeOrca({
      'ORCA-1': issue({
        comments: [
          { body: 'P1 merged in #10. P2 -> ORCA-5. P3 -> ORCA-6.', createdAt: '2' },
          { body: PLAN, createdAt: '1' }
        ]
      }),
      'ORCA-2': issue({
        comments: [{ body: 'ORCA-2 plan\nP1 a (#20)\nP2 b (#21)', createdAt: '1' }]
      }),
      'ORCA-3': issue({ description: 'No plan here.' }),
      'ORCA-4': new Error('Plane is down'),
      'ORCA-5': issue({ state: 'Todo', group: 'unstarted' }),
      'ORCA-6': issue({ state: 'Done', group: 'completed' })
    })
    const result = await unfinishedPlans({
      ids: ['ORCA-1', 'ORCA-2', 'ORCA-3', 'ORCA-4'],
      mergedPrs: new Map([10, 20, 21].map((pr) => [pr, ['ORCA-1', 'ORCA-2']])),
      runOrca,
      sleep: noSleep
    })
    expect(result.planned).toBe(2)
    expect(result.tickets).toEqual([
      {
        id: 'ORCA-1',
        state: 'In Progress',
        parts: [
          {
            id: 'P2',
            title: 'the CLI',
            state: 'ticketed',
            prs: [],
            tickets: ['ORCA-5'],
            ticketStates: [{ id: 'ORCA-5', state: 'Todo' }]
          }
        ]
      }
    ])
    expect(result.unread).toEqual([{ id: 'ORCA-4', error: 'Plane is down' }])
  })

  it('flags a part neither merged nor ticketed, and an unmerged PR stays open', async () => {
    const { runOrca } = fakeOrca({
      'ORCA-1': issue({
        comments: [
          { body: 'P1 is #11, not merged yet.', createdAt: '2' },
          { body: PLAN, createdAt: '1' }
        ]
      })
    })
    const result = await unfinishedPlans({
      ids: ['ORCA-1'],
      mergedPrs: new Map(),
      runOrca,
      sleep: noSleep
    })
    expect(result.tickets[0].parts.map(({ id, state, prs }) => [id, state, prs])).toEqual([
      ['P1', 'open', [11]],
      ['P2', 'open', []],
      ['P3', 'open', []]
    ])
  })
})
