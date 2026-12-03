import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  lastFinalTag,
  mergedPrTickets,
  parseSubject,
  rangeEntries
} from './release-check-range.mjs'

describe('parseSubject', () => {
  it('takes the trailing ticket and PR of a squash subject', () => {
    expect(parseSubject('fix(team-scene): the lead finishes its walk (ORCA-1360) (#1603)')).toEqual(
      {
        subject: 'fix(team-scene): the lead finishes its walk (ORCA-1360) (#1603)',
        type: 'fix',
        title: 'the lead finishes its walk',
        tickets: ['ORCA-1360'],
        pr: 1603
      }
    )
  })

  it('ignores a ticket named mid-sentence and reads a list of tickets', () => {
    const one = parseSubject('fix(editor): patch until ORCA-1035 bumps tiptap (ORCA-1522) (#1567)')
    expect(one.tickets).toEqual(['ORCA-1522'])
    const many = parseSubject('feat: two parts (ORCA-1, ORCA-2) (#10)')
    expect(many.tickets).toEqual(['ORCA-1', 'ORCA-2'])
    expect(many.title).toBe('two parts')
  })

  it('keeps a subject with no ticket or no PR, with nulls', () => {
    expect(parseSubject('chore(release): bump version to 1.4.160')).toMatchObject({
      type: 'chore',
      tickets: [],
      pr: null
    })
    expect(parseSubject('ci: verify (#12)')).toMatchObject({ type: 'ci', tickets: [], pr: 12 })
  })
})

describe('lastFinalTag', () => {
  it('skips release candidates and the tag being released', () => {
    const tags = ['v1.4.160-lab.125.rc', 'v1.4.160-lab.124', 'v1.4.160-lab.123']
    expect(lastFinalTag(tags)).toBe('v1.4.160-lab.124')
    expect(lastFinalTag(tags, 'v1.4.160-lab.124')).toBe('v1.4.160-lab.123')
  })

  it('is null when there is no final tag', () => {
    expect(lastFinalTag(['v1.0.0-lab.1.rc'])).toBeNull()
  })
})

describe('rangeEntries', () => {
  it('drops the version bumps a release writes', () => {
    const entries = rangeEntries([
      'chore(release): bump version to 1.4.160-lab.124',
      'fix(game): one (ORCA-1) (#2)'
    ])
    expect(entries.map((one) => one.pr)).toEqual([2])
  })
})

describe('mergedPrTickets', () => {
  it('maps each PR whose squash commit is in the ref to its tickets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-check-range-'))
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...args], {
        cwd: dir,
        stdio: 'pipe'
      })
    try {
      git('init', '-q')
      git('checkout', '-q', '-b', 'main')
      git('commit', '-q', '--allow-empty', '-m', 'feat: one (ORCA-1) (#1)')
      git('commit', '-q', '--allow-empty', '-m', 'chore(release): bump version')
      git('checkout', '-q', '-b', 'open-pr')
      git('commit', '-q', '--allow-empty', '-m', 'feat: two (ORCA-1) (#2)')
      expect([...mergedPrTickets(dir, 'main')]).toEqual([[1, ['ORCA-1']]])
      expect(mergedPrTickets(dir, 'open-pr').get(2)).toEqual(['ORCA-1'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
