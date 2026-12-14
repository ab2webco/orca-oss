import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { excludeProvenVerbatimFiles } from './check-changed-code-quality.mjs'
import {
  UPSTREAM_PIN_PATH,
  VERBATIM_MANIFEST_PATH,
  main,
  parseVerbatimManifest,
  proveVerbatimPaths
} from './upstream-verbatim.mjs'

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

function newRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'upstream-verbatim-'))
  dirs.push(dir)
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.invalid')
  git(dir, 'config', 'user.name', 'test')
  git(dir, 'config', 'core.autocrlf', 'false')
  return dir
}

function upstreamRepo() {
  const dir = newRepo()
  writeFile(dir, 'src/a.ts', 'export const a = 1\n')
  writeFile(dir, 'src/b.ts', 'export const b = 2\n')
  writeFile(dir, 'src/c.ts', 'export const c = 3\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'upstream')
  return { dir, commit: git(dir, 'rev-parse', 'HEAD') }
}

function pinAndList(root, commit, repository, paths) {
  writeFile(root, UPSTREAM_PIN_PATH, JSON.stringify({ tag: 'v0', commit, repository }))
  writeFile(root, VERBATIM_MANIFEST_PATH, `# copies\n${paths.join('\n')}\n`)
}

describe('upstream verbatim proof', () => {
  it('proves unedited copies and reports edited, missing and non-upstream paths', () => {
    const upstream = upstreamRepo()
    const ours = newRepo()
    writeFile(ours, 'src/a.ts', 'export const a = 1\n')
    writeFile(ours, 'src/b.ts', 'export const b = 2 // our edit\n')
    writeFile(ours, 'src/d.ts', 'export const d = 4\n')
    pinAndList(ours, upstream.commit, pathToFileURL(upstream.dir).href, [
      'src/a.ts',
      'src/b.ts',
      'src/c.ts',
      'src/d.ts'
    ])

    const result = proveVerbatimPaths(ours)

    expect(result.available).toBe(true)
    expect([...result.proven]).toEqual(['src/a.ts'])
    expect(result.mismatched).toEqual(['src/b.ts'])
    expect(result.missing).toEqual(['src/c.ts'])
    expect(result.notUpstream).toEqual(['src/d.ts'])
    expect(main(ours)).toBe(1)
  })

  it('passes when every listed copy matches and the commit is already local', () => {
    const ours = newRepo()
    writeFile(ours, 'src/a.ts', 'export const a = 1\n')
    git(ours, 'add', '-A')
    git(ours, 'commit', '-qm', 'pinned')
    const commit = git(ours, 'rev-parse', 'HEAD')
    pinAndList(ours, commit, 'https://example.invalid/never-fetched.git', ['src/a.ts'])

    expect(main(ours)).toBe(0)
  })

  it('proves nothing when the upstream commit cannot be read', () => {
    const ours = newRepo()
    writeFile(ours, 'src/a.ts', 'export const a = 1\n')
    pinAndList(ours, 'f'.repeat(40), pathToFileURL(path.join(ours, 'missing')).href, ['src/a.ts'])

    const result = proveVerbatimPaths(ours)

    expect(result.available).toBe(false)
    expect(result.proven.size).toBe(0)
    expect(main(ours)).toBe(1)
  })

  it('needs no upstream at all while the manifest is empty', () => {
    const ours = newRepo()
    writeFile(ours, VERBATIM_MANIFEST_PATH, '# nothing copied yet\n')

    expect(main(ours)).toBe(0)
  })

  it('refuses a manifest path that leaves the repo', () => {
    expect(() => parseVerbatimManifest('../outside.ts\n')).toThrow(/repo-relative/)
    expect(parseVerbatimManifest('# c\n\nsrc/a.ts\r\nsrc/a.ts\n')).toEqual(['src/a.ts'])
  })
})

describe('changed-code gate and upstream copies', () => {
  const ranges = () =>
    new Map([
      ['src/a.ts', [{ start: 1, end: 1 }]],
      ['src/b.ts', [{ start: 1, end: 1 }]]
    ])

  it('skips only the files git proved identical to upstream', () => {
    const rangesByFile = ranges()
    const prove = () => ({
      paths: ['src/a.ts', 'src/b.ts'],
      available: true,
      proven: new Set(['src/a.ts'])
    })

    expect(excludeProvenVerbatimFiles('/repo', rangesByFile, prove)).toBe(1)
    expect([...rangesByFile.keys()]).toEqual(['src/b.ts'])
  })

  it('skips nothing when the upstream commit is unavailable', () => {
    const rangesByFile = ranges()
    const prove = () => ({ paths: ['src/a.ts'], available: false, proven: new Set() })

    expect(excludeProvenVerbatimFiles('/repo', rangesByFile, prove)).toBe(0)
    expect(rangesByFile.size).toBe(2)
  })
})

describe('React Doctor gate and upstream copies', () => {
  it('adds proven copies to ignore.files and keeps the package.json rules', async () => {
    const { reactDoctorConfigSkipping } = await import('./check-react-doctor-changed.mjs')
    const config = reactDoctorConfigSkipping(
      { rules: { 'react-doctor/js-combine-iterations': 'off' }, ignore: { files: ['keep/**'] } },
      new Set(['src/b [x].tsx', 'src/a.tsx'])
    )

    expect(config).toEqual({
      rules: { 'react-doctor/js-combine-iterations': 'off' },
      ignore: { files: ['keep/**', 'src/a.tsx', 'src/b \\[x\\].tsx'] }
    })
  })
})

describe('pre-commit hook and upstream copies', () => {
  it('leaves listed copies out of lint and format and keeps every other staged file', async () => {
    const { withoutVerbatimCopies } = await import('../lint-staged.config.mjs')
    const ours = newRepo()
    writeFile(ours, VERBATIM_MANIFEST_PATH, '# copies\nsrc/copied.ts\n')

    const kept = withoutVerbatimCopies(
      [path.join(ours, 'src/copied.ts'), path.join(ours, 'src/ours.ts')],
      ours
    )

    expect(kept).toEqual([path.join(ours, 'src/ours.ts')])
  })
})
