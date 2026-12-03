import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  PARITY_DOC,
  changedRows,
  parityReport,
  parseParity,
  readParityAt
} from './release-check-parity.mjs'

const table = (rows) =>
  [
    '# Parity',
    '',
    'Intro text | with a pipe is not a table row.',
    '',
    '## 2D -> 3D team scene',
    '',
    '| Behaviour | Original | Port | Ticket |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    '## Desktop -> phone',
    '',
    '| Behaviour | Original | Port | Ticket |',
    '| :-- | :-- | :-- | :-- |',
    '| Answer an ask | Team panel | yes | ORCA-5 |',
    '',
    '## How to update',
    '',
    '| Port cell | Means |',
    '| --- | --- |',
    '| yes | all of it |'
  ].join('\n')

const doc = table([
  '| One figure per member | Figures 2D | yes | ORCA-1 |',
  '| Hover names the member | tooltip | partial: no tooltip on Office | ORCA-2 |',
  '| Reduced motion | still frame | no | |',
  '| Typo row | x | maybe | |'
])

describe('parseParity', () => {
  const pairs = parseParity(doc)

  it('reads each pair section with a Behaviour table, and skips other tables', () => {
    expect(pairs.map((one) => [one.pair, one.rows.length])).toEqual([
      ['2D -> 3D team scene', 4],
      ['Desktop -> phone', 1]
    ])
  })

  it('reads each row and its port state, keeping an unknown value as invalid', () => {
    expect(pairs[0].rows.map((row) => [row.behaviour, row.state, row.ticket])).toEqual([
      ['One figure per member', 'yes', 'ORCA-1'],
      ['Hover names the member', 'partial', 'ORCA-2'],
      ['Reduced motion', 'no', ''],
      ['Typo row', 'invalid', '']
    ])
    expect(pairs[0].rows[1].port).toBe('partial: no tooltip on Office')
  })

  it('reads nothing from an empty or missing document', () => {
    expect(parseParity('')).toEqual([])
    expect(parseParity(null)).toEqual([])
  })
})

describe('changedRows', () => {
  it('lists added rows and rows whose port cell changed, not unchanged ones', () => {
    const before = parseParity(
      table([
        '| One figure per member | Figures 2D | yes | ORCA-1 |',
        '| Hover names the member | tooltip | no | ORCA-2 |'
      ])
    )
    expect(changedRows(before, parseParity(doc))).toEqual([
      {
        pair: '2D -> 3D team scene',
        behaviour: 'Hover names the member',
        from: 'no',
        to: 'partial: no tooltip on Office'
      },
      { pair: '2D -> 3D team scene', behaviour: 'Reduced motion', from: null, to: 'no' },
      { pair: '2D -> 3D team scene', behaviour: 'Typo row', from: null, to: 'maybe' }
    ])
  })
})

describe('parityReport', () => {
  it('lists the gaps per pair, and every row as new when the table did not exist before', () => {
    const report = parityReport({ before: null, after: doc })
    expect(report.pairs.map((one) => [one.pair, one.rows, one.gaps.length])).toEqual([
      ['2D -> 3D team scene', 4, 3],
      ['Desktop -> phone', 1, 0]
    ])
    expect(report.changed).toHaveLength(5)
  })

  it('is null when the range end has no table', () => {
    expect(parityReport({ before: doc, after: null })).toBeNull()
  })
})

describe('readParityAt', () => {
  const repo = mkdtempSync(join(tmpdir(), 'release-parity-'))
  afterAll(() => rmSync(repo, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...args], {
      cwd: repo,
      encoding: 'utf8'
    })

  it('reads the table at a ref, and null at a ref without it', () => {
    git('init', '-q')
    git('commit', '-q', '--allow-empty', '-m', 'empty')
    git('tag', 'before')
    mkdirSync(dirname(join(repo, PARITY_DOC)), { recursive: true })
    writeFileSync(join(repo, PARITY_DOC), doc)
    git('add', '-A')
    git('commit', '-q', '-m', 'table')
    expect(readParityAt(repo, 'before')).toBeNull()
    expect(readParityAt(repo, 'HEAD')).toBe(doc)
  })
})

describe(`the checked-in ${PARITY_DOC}`, () => {
  const pairs = parseParity(readFileSync(PARITY_DOC, 'utf8'))

  it('has the three pairs, each with rows', () => {
    expect(pairs.map((one) => one.pair)).toEqual([
      '2D -> 3D team scene',
      'Desktop -> phone',
      'Local -> paired host'
    ])
    expect(pairs.every((one) => one.rows.length > 0)).toBe(true)
  })

  it('marks every port cell yes, partial or no', () => {
    expect(pairs.flatMap((one) => one.rows).filter((row) => row.state === 'invalid')).toEqual([])
  })

  it('names each behaviour once per pair', () => {
    for (const { rows } of pairs) {
      const names = rows.map((row) => row.behaviour.toLowerCase())
      expect(new Set(names).size).toBe(names.length)
    }
  })
})
