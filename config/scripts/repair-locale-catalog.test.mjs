import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = path.join(import.meta.dirname, 'repair-locale-catalog.mjs')
const OLD_TIME = new Date('2020-01-01T00:00:00Z')

// The policy rewrites a translated path back to the English one, so each fixture has one leaf
// and one cache entry the default run changes.
const EN = { auto: { path: '/home/user/project', label: 'Continue' } }
const ES = { auto: { path: '/inicio/usuario/proyecto', label: 'Continuar' } }
const CACHE = { '/home/user/project': '/inicio/usuario/proyecto' }

let root
let localesDir

const localePath = (name) => path.join(localesDir, name)

function writeFixture(file, value) {
  fs.writeFileSync(localePath(file), `${JSON.stringify(value, null, 2)}\n`)
  fs.utimesSync(localePath(file), OLD_TIME, OLD_TIME)
}

function snapshot() {
  return fs
    .readdirSync(localesDir)
    .sort()
    .map((name) => ({
      name,
      bytes: fs.readFileSync(localePath(name), 'utf8'),
      mtimeMs: fs.statSync(localePath(name)).mtimeMs
    }))
}

function run(...args) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-locale-catalog-'))
  localesDir = path.join(root, 'src', 'renderer', 'src', 'i18n', 'locales')
  fs.mkdirSync(localesDir, { recursive: true })
  writeFixture('en.json', EN)
  writeFixture('es.json', ES)
  writeFixture('.es-catalog-cache.json', CACHE)
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('repair-locale-catalog CLI', () => {
  it('--help prints the usage, exits 0 and leaves every locale file untouched', () => {
    const before = snapshot()
    const result = run('--help')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Usage:')
    for (const flag of ['--locale <code>', '--dry-run', '--help']) {
      expect(result.stdout).toContain(flag)
    }
    expect(snapshot()).toEqual(before)
  })

  it('--dry-run prints each leaf and cache entry it would change and writes nothing', () => {
    const before = snapshot()
    const result = run('--dry-run')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('auto.path: "/inicio/usuario/proyecto" -> "/home/user/project"')
    expect(result.stdout).toContain(
      '"/home/user/project": "/inicio/usuario/proyecto" -> "/home/user/project"'
    )
    expect(result.stdout).not.toContain('auto.label')
    expect(snapshot()).toEqual(before)
  })

  it('--dry-run says "no changes" when the catalog is already repaired', () => {
    writeFixture('es.json', { auto: { path: '/home/user/project', label: 'Continuar' } })
    writeFixture('.es-catalog-cache.json', { '/home/user/project': '/home/user/project' })
    const before = snapshot()
    const result = run('--dry-run', '--locale', 'es')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('es.json: no changes')
    expect(result.stdout).toContain('.es-catalog-cache.json: no changes')
    expect(snapshot()).toEqual(before)
  })

  it('--dry-run does not create a missing cache file', () => {
    fs.rmSync(localePath('.es-catalog-cache.json'))
    const before = snapshot()
    expect(run('--dry-run').status).toBe(0)
    expect(snapshot()).toEqual(before)
  })

  it('an unknown flag prints the error and usage to stderr, exits non-zero and writes nothing', () => {
    const before = snapshot()
    const result = run('--bogus')
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Unknown option: --bogus')
    expect(result.stderr).toContain('Usage:')
    expect(result.stdout).toBe('')
    expect(snapshot()).toEqual(before)
  })

  it('--locale without a value prints the error and usage to stderr, exits non-zero and writes nothing', () => {
    for (const args of [['--locale'], ['--locale', '--dry-run']]) {
      const before = snapshot()
      const result = run(...args)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('--locale needs a value')
      expect(result.stderr).toContain('Usage:')
      expect(snapshot()).toEqual(before)
    }
  })

  it.each([[[]], [['--locale', 'es']]])(
    'with %j it still repairs and writes the catalog',
    (args) => {
      const result = run(...args)
      expect(result.status).toBe(0)
      expect(result.stdout).toBe(
        'Repaired es.json (1 leaf updates)\nRepaired .es-catalog-cache.json (1 cache updates)\n'
      )
      const es = JSON.parse(fs.readFileSync(localePath('es.json'), 'utf8'))
      expect(es.auto).toEqual({ path: '/home/user/project', label: 'Continuar' })
      const cache = JSON.parse(fs.readFileSync(localePath('.es-catalog-cache.json'), 'utf8'))
      expect(cache).toEqual({ '/home/user/project': '/home/user/project' })
    }
  )

  it('still refuses an unsupported locale', () => {
    const before = snapshot()
    const result = run('--locale', 'fr')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Unsupported locale(s): fr')
    expect(snapshot()).toEqual(before)
  })
})
