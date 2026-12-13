import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { spawnWithLateStdin } from './late-stdin-spawn.test-support.mjs'
import { closeMergedTickets, fixesLines, keepOpenLine } from './merged-ticket-close.mjs'

const NOW = Date.parse('2026-12-06T20:00:00Z')

function mergedPr({
  number = 12,
  body = 'Fixes ORCA-99',
  title = 'fix: algo (ORCA-99)',
  mergedAt = '2026-12-06T19:00:00Z'
} = {}) {
  return {
    number,
    title,
    body,
    mergedAt,
    mergeCommit: { oid: '34eaee350c0123456789' }
  }
}

/** A ticket last touched before the merge at 19:00 unless `updatedAt` says otherwise. */
function issue({ comments = [], description = '', updatedAt = '2026-12-06T10:00:00Z' } = {}) {
  return JSON.stringify({
    ok: true,
    result: {
      workItem: { state: { name: 'In Progress', group: 'started' }, description, updatedAt },
      comments: comments.map((body, index) => ({
        body,
        createdAt: `2026-12-06T0${index}:00:00Z`
      }))
    }
  })
}

/** A fake `orca` CLI: answers `plane issue` from `tickets`, records every call. */
function fakeOrca(tickets = { 'ORCA-99': issue() }, { statusFails = false, statusError } = {}) {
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
    if (args[1] === 'status' && (statusFails || statusError)) {
      throw new Error(statusError ?? 'runtime_unavailable')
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

  it('names a close gate refusal apart from a failed move', async () => {
    const statusError =
      'Command failed: orca plane status set --id ORCA-99\nOrca will not move ORCA-99 to Done: it still has open work.'
    const { line, calls } = await sweep({}, fakeOrca(undefined, { statusError }))

    expect(commented(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(close-gate)')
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

  it.each([
    ['Fixes ORCA-99 (part B of 2). Do not close the ticket on merge.'],
    ['Fixes ORCA-99 (part 1 of 3)'],
    ["Fixes ORCA-99; don't close it until the owner checks"]
  ])('a Fixes line that says it is partial: %s', async (body) => {
    const { line, calls } = await sweep({ merged: [mergedPr({ body })] })

    expect(calls).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(partial-fixes)')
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

  // The review's case: a Fixes PR proves the ticket was done when it merged, not that it still is.
  it('a ticket reopened, commented or moved after its Fixes PR merged', async () => {
    const orca = fakeOrca({ 'ORCA-99': issue({ updatedAt: '2026-12-06T19:30:00Z' }) })
    const { line, calls } = await sweep({}, orca)

    expect(moved(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(changed-after-merge)')
  })

  it('a ticket whose last change time cannot be read', async () => {
    const orca = fakeOrca({ 'ORCA-99': issue({ updatedAt: null }) })
    const { line, calls } = await sweep({}, orca)

    expect(moved(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(state-time-unread)')
  })

  // Real shapes from 2026-12-05: In Progress with work left, each with a merged Fixes PR, no open
  // PR, no live member and no Keep open comment.
  it('ORCA-698 and ORCA-1570, whose Fixes PRs merged before the sweep could close', async () => {
    const orca = fakeOrca({
      'ORCA-698': issue({
        comments: ['Merged in #1659. Left open until the owner confirms on a clean Intel Mac.'],
        updatedAt: '2026-12-04T15:49:37Z'
      }),
      'ORCA-1570': issue({ updatedAt: '2026-12-04T01:45:16Z' })
    })
    const { line, calls } = await sweep(
      {
        inProgress: ['ORCA-698', 'ORCA-1570'],
        merged: [
          mergedPr({
            number: 1659,
            body: 'Fixes ORCA-698',
            title: 'fix (ORCA-698)',
            mergedAt: '2026-12-04T15:42:59Z'
          }),
          mergedPr({
            number: 1655,
            body: 'Fixes ORCA-1570',
            title: 'fix (ORCA-1570)',
            mergedAt: '2026-12-04T04:20:17Z'
          })
        ]
      },
      orca
    )

    expect(calls).toEqual([])
    expect(line).toBe(
      'board-closed:none | board-drift:ORCA-698(merged-before-sweep),ORCA-1570(merged-before-sweep)'
    )

    // The same 698 shape after the floor: its post-merge comment holds it.
    const later = await sweep(
      {
        inProgress: ['ORCA-698'],
        merged: [
          mergedPr({ number: 1659, body: 'Fixes ORCA-698', mergedAt: '2026-12-06T15:42:59Z' })
        ]
      },
      fakeOrca({ 'ORCA-698': issue({ updatedAt: '2026-12-06T15:49:37Z' }) })
    )
    expect(later.line).toBe('board-closed:none | board-drift:ORCA-698(changed-after-merge)')
  })

  it('a ticket Plane did not answer', async () => {
    const orca = fakeOrca({ 'ORCA-99': new Error('runtime_unavailable') })
    const { line, calls } = await sweep({}, orca)

    expect(moved(calls)).toEqual([])
    expect(line).toBe('board-closed:none | board-drift:ORCA-99(plane-unread)')
  })
})

// A loaded machine can start the sweep before its input arrives; it must wait, not crash on EAGAIN.
it('reads its sweep input when it reaches stdin after the script started', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'merged-ticket-close-'))
  try {
    const cli = join(dir, 'orca')
    writeFileSync(cli, '#!/bin/sh\necho \'{"result":[]}\'\n')
    chmodSync(cli, 0o755)
    const result = await spawnWithLateStdin(
      [resolve(import.meta.dirname, 'merged-ticket-close.mjs')],
      JSON.stringify({ inProgress: [], merged: [], open: [], terminals: [] }),
      { env: { ...process.env, ORCA_CLI_COMMAND: cli } }
    )
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('board-closed:none | board-drift:none\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
