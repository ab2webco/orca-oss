import { describe, expect, it } from 'vitest'
import { missedBy, readEscapes } from './release-check-escapes.mjs'

describe('missedBy', () => {
  it('takes the newest Missed by line and names its check', () => {
    expect(
      missedBy([
        'Fixed in #12.',
        'Escaped.\nMissed by: parity: Desktop -> phone, "The team scene"',
        'Missed by: unit'
      ])
    ).toEqual({ kind: 'parity', text: 'parity: Desktop -> phone, "The team scene"' })
  })

  it('reads HTML and bold labels, and leaves an unknown check unnamed', () => {
    expect(missedBy(['<p><strong>Missed by:</strong> E2E team-scene.spec.ts</p>'])).toEqual({
      kind: 'e2e',
      text: 'E2E team-scene.spec.ts'
    })
    expect(missedBy(['Missed by: luck'])).toEqual({ kind: null, text: 'luck' })
    expect(missedBy(['nothing here', undefined])).toBeNull()
  })
})

const state = (name, group) => ({ name, group })

function item(identifier, overrides = {}) {
  return {
    identifier,
    title: `defect ${identifier}`,
    labels: ['release-escape'],
    state: state('Todo', 'unstarted'),
    createdAt: '2026-12-01T10:00:00-05:00',
    ...overrides
  }
}

function issue(comments) {
  return JSON.stringify({
    ok: true,
    result: { workItem: { state: state('Todo', 'unstarted'), description: '' }, comments }
  })
}

/** A fake `orca` that answers the label search with `found` and each `plane issue` from `tickets`. */
function fakeOrca(found, tickets = {}) {
  const calls = []
  const runOrca = async (args) => {
    calls.push(args)
    if (args[1] === 'search') {
      if (found instanceof Error) {
        throw found
      }
      return JSON.stringify({ ok: true, result: found })
    }
    const answer = tickets[args[2]] ?? issue([])
    if (answer instanceof Error) {
      throw answer
    }
    return answer
  }
  return { calls, runOrca }
}

const noSleep = async () => {}

describe('readEscapes', () => {
  it('lists open escapes of the release projects, and closed ones filed since --from', async () => {
    const { calls, runOrca } = fakeOrca(
      [
        item('ORCA-20', { state: state('Done', 'completed'), createdAt: '2026-11-01T00:00:00Z' }),
        item('ORCA-9', { state: state('Done', 'completed') }),
        item('ORCA-31', { createdAt: '2026-10-01T00:00:00Z' }),
        item('BLU-4'),
        item('ORCA-5', { labels: ['release'] }),
        item('ORCA-12', { state: state('In Progress', 'started') })
      ],
      {
        'ORCA-12': issue([
          { body: 'Missed by: what-to-test', createdAt: '2026-12-02T00:00:00Z' },
          { body: 'Missed by: unit', createdAt: '2026-12-01T00:00:00Z' }
        ]),
        'ORCA-31': new Error('runtime closed the connection')
      }
    )
    const escapes = await readEscapes({
      runOrca,
      keys: ['ORCA'],
      from: 'v1-lab.2',
      since: '2026-11-20T00:00:00Z',
      sleep: noSleep
    })
    expect(calls[0]).toEqual(['plane', 'search', 'label = "release-escape"', '--json'])
    expect(escapes.from).toBe('v1-lab.2')
    expect(escapes.items.map((one) => [one.id, one.open])).toEqual([
      ['ORCA-12', true],
      ['ORCA-31', true],
      ['ORCA-9', false]
    ])
    expect(escapes.items[0].check).toEqual({ kind: 'what-to-test', text: 'what-to-test' })
    expect(escapes.items[1]).toMatchObject({
      check: null,
      readError: 'runtime closed the connection'
    })
    expect(escapes.items[2].check).toBeNull()
  })

  it('keeps only open escapes when no --from date is known', async () => {
    const { runOrca } = fakeOrca([item('ORCA-1', { state: state('Done', 'completed') })])
    expect((await readEscapes({ runOrca, keys: [], sleep: noSleep })).items).toEqual([])
  })

  it('returns the error when the search fails after its retries', async () => {
    const { calls, runOrca } = fakeOrca(new Error('not logged in to Plane\nmore'))
    expect(await readEscapes({ runOrca, keys: ['ORCA'], sleep: noSleep })).toEqual({
      error: 'not logged in to Plane'
    })
    expect(calls).toHaveLength(3)
  })
})
