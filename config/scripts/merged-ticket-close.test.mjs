import { describe, expect, it } from 'vitest'
import { closeMergedTickets, fixesLines, keepOpenLine } from './merged-ticket-close.mjs'

const NOW = Date.parse('2026-12-05T20:00:00Z')

function mergedPr({ number = 12, body = 'Fixes ORCA-99', title = 'fix: algo (ORCA-99)' } = {}) {
  return {
    number,
    title,
    body,
    mergedAt: '2026-12-05T19:00:00Z',
    mergeCommit: { oid: '34eaee350c0123456789' }
  }
}

function issue({ comments = [], description = '' } = {}) {
  return JSON.stringify({
    ok: true,
    result: {
      workItem: { state: { name: 'In Progress', group: 'started' }, description },
      comments: comments.map((body, index) => ({
        body,
        createdAt: `2026-12-05T1${index}:00:00Z`
      }))
    }
  })
}

/** A fake `orca` CLI: answers `plane issue` from `tickets`, records every call. */
function fakeOrca(tickets = { 'ORCA-99': issue() }, { statusFails = false } = {}) {
  const calls = []
  const runOrca = async (args) => {
    calls.push(args)
    if (args[1] === 'issue') {
      const answer = tickets[args[2]]
      if (answer instanceof Error || answer === undefined) {
        throw answer ?? new Error('not found')
      }
      return answer
    }
    if (args[1] === 'status' && statusFails) {
      throw new Error('runtime_unavailable')
    }
    return '{"ok":true}'
  }
  return { calls, runOrca }
}

const moved = (calls) => calls.filter((args) => args[1] === 'status')
const commented = (calls) => calls.filter((args) => args[1] === 'comment')

async function sweep(input, orca = fakeOrca()) {
  const line = await closeMergedTickets({
    input: { inProgress: ['ORCA-99'], merged: [mergedPr()], open: [], terminals: [], ...input },
    runOrca: orca.runOrca,
    now: NOW,
    sleep: async () => {}
  })
  return { line, calls: orca.calls }
}

describe('fixesLines', () => {
  it('reads every ticket a Fixes line names, and only at a line start', () => {
    expect(
      fixesLines('## Linked Issue\n\nFixes ORCA-1277 and ORCA-1265\n').map((f) => f.id)
    ).toEqual(['ORCA-1277', 'ORCA-1265'])
    expect(fixesLines('Fixes ORCA-1583. Supersedes #1644.')).toEqual([
      { id: 'ORCA-1583', line: 'Fixes ORCA-1583. Supersedes #1644.' }
    ])
    expect(fixesLines('Part of ORCA-99\nRefs ORCA-98\nthis never fixes ORCA-97')).toEqual([])
    // The template's unfilled line names no ticket.
    expect(fixesLines('Fixes ORCA-\n')).toEqual([])
  })
})

describe('keepOpenLine', () => {
  it('holds on the newest Keep open comment until a newer Close comment lifts it', () => {
    expect(keepOpenLine(['captures attached', 'Keep open: owner live check'])).toBe(
      'Keep open: owner live check'
    )
    expect(keepOpenLine(['Close: live check passed', 'Keep open: owner live check'])).toBeNull()
    expect(keepOpenLine(['we should keep open the door'])).toBeNull()
  })
})

describe('closing a ticket a merged PR fixed', () => {
  it('moves it to Done and comments the PR, its merge sha and the Fixes line', async () => {
    const { line, calls } = await sweep({})

    expect(moved(calls)).toEqual([
      ['plane', 'status', 'set', '--id', 'ORCA-99', '--project', expect.any(String), '--to', 'Done']
    ])
    const body = commented(calls)[0].at(-1)
    expect(body).toContain('#12')
    expect(body).toContain('34eaee350c')
    expect(body).toContain('"Fixes ORCA-99"')
    expect(line).toBe('board-closed:ORCA-99(#12) | board-drift:none')
  })

  it('names a failed move as drift and writes no comment', async () => {
    const { line, calls } = await sweep({}, fakeOrca(undefined, { statusFails: true }))

    expect(commented(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(move-failed)')
  })

  it('leaves alone a ticket that is not In Progress', async () => {
    const { line, calls } = await sweep({ inProgress: [] })

    expect(calls).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:none')
  })

  it("ignores the project's own identifier that the board JSON also carries", async () => {
    // Seen live: `..|objects|.identifier` over `plane list --json` yields `ORCA` beside each ticket.
    const { line } = await sweep({ inProgress: ['ORCA-99', 'ORCA'] })

    expect(line).toBe('board-closed:ORCA-99(#12) | board-drift:none')
  })
})

describe('what keeps a merged ticket open', () => {
  it.each([
    ['Part of ORCA-99', 'a Part of line'],
    ['Refs ORCA-99', 'a Refs line'],
    ['Delivers the first part.', 'no Fixes line at all']
  ])('a PR whose body has %s (%s)', async (body) => {
    const { line, calls } = await sweep({ merged: [mergedPr({ body })] })

    expect(moved(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(no-fixes-line)')
  })

  it('another open PR for the ticket', async () => {
    const { line, calls } = await sweep({
      open: [{ number: 13, title: 'fix: part two (ORCA-99)', body: 'Fixes ORCA-99' }]
    })

    expect(calls).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(open-pr#13)')
  })

  it('a member pane in the ticket worktree that printed in the last 10 minutes', async () => {
    const terminal = {
      liveness: 'running',
      branch: 'refs/heads/someone/orca-99',
      worktreePath: '/w/orca-99',
      lastOutputAt: NOW - 60_000
    }
    const { line, calls } = await sweep({ terminals: [terminal] })

    expect(calls).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(live-member)')

    // An idle pane is a member that finished, so it does not hold the ticket.
    const idle = await sweep({ terminals: [{ ...terminal, lastOutputAt: NOW - 11 * 60_000 }] })
    expect(idle.line).toBe('board-closed:ORCA-99(#12) | board-drift:none')
    // ORCA-990 is not ORCA-99.
    const other = await sweep({
      terminals: [{ ...terminal, branch: 'b/orca-990', worktreePath: '/w/orca-990' }]
    })
    expect(other.line).toBe('board-closed:ORCA-99(#12) | board-drift:none')
  })

  it('a Keep open comment from the lead', async () => {
    const orca = fakeOrca({ 'ORCA-99': issue({ comments: ['Keep open: captures for the owner'] }) })
    const { line, calls } = await sweep({}, orca)

    expect(moved(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(keep-open)')
  })

  it('but not a Keep open line in the description, which only a comment can set', async () => {
    const orca = fakeOrca({ 'ORCA-99': issue({ description: 'Keep open: forever' }) })

    expect((await sweep({}, orca)).line).toBe('board-closed:ORCA-99(#12) | board-drift:none')
  })

  it('a split plan with a part neither merged nor ticketed', async () => {
    const plan = 'ORCA-99 plan\nP1 the store, #12\nP2 the panel'
    const orca = fakeOrca({ 'ORCA-99': issue({ comments: [plan] }) })
    const { line, calls } = await sweep({}, orca)

    expect(moved(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(plan-P2-left)')
  })

  it('a ticket Plane did not answer', async () => {
    const orca = fakeOrca({ 'ORCA-99': new Error('runtime_unavailable') })
    const { line, calls } = await sweep({}, orca)

    expect(moved(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(plane-unread)')
  })
})
