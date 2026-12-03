import { describe, expect, it } from 'vitest'
import {
  CAPABILITY,
  FRAGMENT,
  LEAK,
  LONG,
  WRAPPED,
  wrappedRows
} from './dispatch-capability-fixture-tokens'

// ORCA-1556: the run dir whose prompt failed the narrow-grid tests in merge-queue run 47057415225.
const RUN_DIR_PROMPT = '/tmp/orca-e2e-run-ZXQvn9/orca-e2e-repo-Wmd66W$'

/** How the grid tail draws one row (AgentGridCellTerminalTail). */
function tailRow(text: string): string {
  return `<div data-tail-row="0"><span data-tail-color="default" class="">${text}</span></div>`
}

/** A terminal's hard wrap: `cols` chars per row. */
function hardWrap(text: string, cols: number): string[] {
  const rows: string[] = []
  for (let start = 0; start < text.length; start += cols) {
    rows.push(text.slice(start, start + cols))
  }
  return rows
}

describe('FRAGMENT', () => {
  it('finds each bare row of the hanging-indent wrap, down to its 3-char tail', () => {
    const rows = wrappedRows(70).split('\n').slice(3, 7)
    expect(rows.at(-1)).toBe(`     ${WRAPPED.slice(45)} --type heartbeat`)
    expect(WRAPPED.slice(45)).toHaveLength(3)
    for (const row of rows) {
      expect(row).toMatch(FRAGMENT)
      expect(tailRow(row)).toMatch(FRAGMENT)
    }
  })

  it.each([31, 47, 64, 80, 109])(
    'finds each of the last three rows of LONG wrapped at %i cols',
    (cols) => {
      const rows = hardWrap(`> check ${LONG} --type heartbeat`, cols)
      const tokenRows = rows.filter((row) => /[QXJZ]{3}/.test(row))
      expect(tokenRows.length).toBeGreaterThanOrEqual(3)
      for (const row of tokenRows.slice(-3)) {
        expect(tailRow(row)).toMatch(FRAGMENT)
      }
    }
  )

  it('finds a fragment that fills a row with no space around it', () => {
    for (const piece of ['QXJ', 'ZQX', 'QXJZQX', LONG.slice(5, 40)]) {
      expect(tailRow(piece)).toMatch(FRAGMENT)
    }
  })

  // Why: the row a per-row-only redactor left in the rendered grid tail, inverse video and all.
  it('finds a fragment that starts right after an SGR sequence', () => {
    expect(tailRow('[7mJZQXJZQXJZQXJZQXJ[27m done')).toMatch(FRAGMENT)
    expect(tailRow('\x1b[7mJZQXJ\x1b[27m done')).toMatch(FRAGMENT)
  })

  it('ignores the random suffixes of the run dir in a shell prompt', () => {
    expect(RUN_DIR_PROMPT).not.toMatch(FRAGMENT)
    expect(tailRow(RUN_DIR_PROMPT)).not.toMatch(FRAGMENT)
    expect('/tmp/orca-e2e-run-QXJa1b/orca-e2e-repo-b2ZQXJ/').not.toMatch(FRAGMENT)
  })
})

describe('LEAK', () => {
  it.each([24, 40, 64])('finds every row of the capability wrapped at %i cols', (cols) => {
    const command = `orca orchestration send --dispatch-capability ${CAPABILITY} --type heartbeat`
    for (const row of hardWrap(command, cols).filter((candidate) => /QQQQ|ZZZZ/.test(candidate))) {
      expect(tailRow(row)).toMatch(LEAK)
    }
  })

  it('finds a body piece that starts right after an SGR sequence', () => {
    expect(tailRow('[7mQQQQQe2eZZ[27m')).toMatch(LEAK)
  })

  it('ignores a run dir whose random suffix holds four Qs or Zs', () => {
    expect('/tmp/orca-e2e-run-QQQQv9/orca-e2e-repo-ZZZZ6W$').not.toMatch(LEAK)
  })
})
