import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { collectAddedLineRanges } from './check-changed-code-quality.mjs'
import { filesReactDoctorSkips } from './check-react-doctor-changed.mjs'
import { parseRenameStatus, renamesSinceBase } from './git-renames-since-base.mjs'

const dirs = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function writeFile(root, file, text) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}

const body = (name, lines) =>
  Array.from({ length: lines }, (_, index) => `export const ${name}${index} = ${index}\n`).join('')

// A base commit, then one exact move, one move with an edited line, and one new file.
function repoWithMoves() {
  const root = mkdtempSync(path.join(tmpdir(), 'git-renames-'))
  dirs.push(root)
  git(root, 'init', '-q')
  git(root, 'config', 'user.email', 'test@example.invalid')
  git(root, 'config', 'user.name', 'test')
  writeFile(root, 'src/chat/exact.ts', body('exact', 30))
  writeFile(root, 'src/chat/partial.ts', body('partial', 30))
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'base')
  const base = git(root, 'rev-parse', 'HEAD')
  mkdirSync(path.join(root, 'src/terminal-chat'))
  git(root, 'mv', 'src/chat/exact.ts', 'src/terminal-chat/exact.ts')
  git(root, 'mv', 'src/chat/partial.ts', 'src/terminal-chat/partial.ts')
  const edited = body('partial', 30).replace(
    'export const partial4 = 4',
    'export const partial4 = 44'
  )
  writeFile(root, 'src/terminal-chat/partial.ts', edited)
  writeFile(root, 'src/terminal-chat/new.ts', 'export const fresh = 1\n')
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'move')
  return { root, base }
}

describe('renamed files in the changed-code gates', () => {
  it('skips an exact move and counts only the edited line of a partial move', () => {
    const { root, base } = repoWithMoves()

    const { rangesByFile } = collectAddedLineRanges(root, base)

    expect(rangesByFile.has('src/terminal-chat/exact.ts')).toBe(false)
    expect(rangesByFile.get('src/terminal-chat/partial.ts')).toEqual([{ start: 5, end: 5 }])
    expect(rangesByFile.get('src/terminal-chat/new.ts')).toEqual([{ start: 1, end: 1 }])
  })

  it('tells exact moves from partial ones, with the old path of each partial move', () => {
    const { root, base } = repoWithMoves()

    const renames = renamesSinceBase(root, base)

    expect([...renames.exact]).toEqual(['src/terminal-chat/exact.ts'])
    expect([...renames.partial]).toEqual([['src/terminal-chat/partial.ts', 'src/chat/partial.ts']])
    expect([...filesReactDoctorSkips(new Set(['src/up.ts']), renames)].sort()).toEqual([
      'src/terminal-chat/exact.ts',
      'src/terminal-chat/partial.ts',
      'src/up.ts'
    ])
  })

  it('parses rename, copy and plain entries from name-status output', () => {
    const output = [
      'M',
      'a.ts',
      'R100',
      'old.ts',
      'new.ts',
      'C075',
      'x.ts',
      'y.ts',
      'R087',
      'p.ts',
      'q.ts',
      ''
    ].join('\0')

    expect(parseRenameStatus(output)).toEqual([
      { score: 100, from: 'old.ts', to: 'new.ts' },
      { score: 87, from: 'p.ts', to: 'q.ts' }
    ])
  })
})
