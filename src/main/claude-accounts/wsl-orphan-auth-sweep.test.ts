import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildOrphanWslAuthSweepScript,
  parseOrphanWslAuthSweepOutput
} from './wsl-orphan-auth-sweep'

const DAY_AND_AN_HOUR_AGO = (Date.now() - 25 * 60 * 60 * 1000) / 1000

describe('orphan WSL Claude auth dir sweep (ORCA-1381)', () => {
  let home: string
  let root: string

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'orca-wsl-orphan-sweep-'))
    root = join(home, '.local', 'share', 'orca', 'claude-accounts')
    mkdirSync(root, { recursive: true })
  })

  afterEach(() => {
    rmSync(home, { recursive: true, force: true })
  })

  function authDir(
    id: string,
    options: { marker?: string; extra?: string; aged?: boolean; under?: string } = {}
  ): string {
    const auth = join(options.under ?? root, id, 'auth')
    mkdirSync(auth, { recursive: true })
    const marker = join(auth, '.orca-managed-claude-auth')
    writeFileSync(marker, `${options.marker ?? id}\n`)
    if (options.extra) {
      writeFileSync(join(auth, options.extra), '{}')
    }
    if (options.aged !== false) {
      utimesSync(marker, DAY_AND_AN_HOUR_AGO, DAY_AND_AN_HOUR_AGO)
    }
    return join(options.under ?? root, id)
  }

  function sweep(registeredIds: string[]): string[] {
    const stdout = execFileSync('bash', ['-c', buildOrphanWslAuthSweepScript(registeredIds)], {
      encoding: 'utf-8',
      env: { ...process.env, HOME: home }
    })
    return parseOrphanWslAuthSweepOutput(stdout)
  }

  it('removes an unregistered dir that holds only its own marker for over a day', () => {
    const orphan = authDir('0a1b-orphan')

    expect(sweep([])).toEqual(['0a1b-orphan'])
    expect(existsSync(orphan)).toBe(false)
  })

  it('keeps registered, fresh, credentialed and foreign-marker dirs', () => {
    const kept = [
      authDir('registered', {}),
      authDir('fresh', { aged: false }),
      authDir('with-login', { extra: '.credentials.json' }),
      authDir('foreign', { marker: 'someone-else' })
    ]

    expect(sweep(['registered'])).toEqual([])
    for (const dir of kept) {
      expect(existsSync(dir)).toBe(true)
    }
  })

  it('never follows a symlinked account dir out of the managed root', () => {
    const outside = mkdtempSync(join(tmpdir(), 'orca-wsl-orphan-outside-'))
    try {
      const target = authDir('linked', { under: outside })
      symlinkSync(target, join(root, 'linked'))

      expect(sweep([])).toEqual([])
      expect(existsSync(join(target, 'auth', '.orca-managed-claude-auth'))).toBe(true)
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('does nothing when the managed root does not exist', () => {
    rmSync(root, { recursive: true, force: true })
    expect(sweep([])).toEqual([])
  })

  it('reads removed ids from wsl.exe output with NULs and CRLF', () => {
    expect(parseOrphanWslAuthSweepOutput('a-1\r\n\0b-2\n\n')).toEqual(['a-1', 'b-2'])
  })
})

describe('sweepOrphanWslClaudeAuthDirs', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.doUnmock('node:child_process')
    vi.resetModules()
  })

  it('runs the sweep in the named distro and resolves the removed ids', async () => {
    const execFile = vi.fn((_file, _args, _options, callback) => callback(null, 'gone-1\n', ''))
    vi.doMock('node:child_process', () => ({ execFile }))
    const { sweepOrphanWslClaudeAuthDirs } = await import('./wsl-orphan-auth-sweep')

    await expect(sweepOrphanWslClaudeAuthDirs('Ubuntu', ['keep-1'])).resolves.toEqual(['gone-1'])
    expect(execFile.mock.calls[0][0]).toBe('wsl.exe')
    expect(execFile.mock.calls[0][1].slice(0, 5)).toEqual(['-d', 'Ubuntu', '--', 'bash', '-lc'])
  })

  it('resolves no ids when wsl.exe fails, so an add never fails on the sweep', async () => {
    const execFile = vi.fn((_file, _args, _options, callback) => callback(new Error('timeout')))
    vi.doMock('node:child_process', () => ({ execFile }))
    const { sweepOrphanWslClaudeAuthDirs } = await import('./wsl-orphan-auth-sweep')

    await expect(sweepOrphanWslClaudeAuthDirs('Ubuntu', [])).resolves.toEqual([])
  })
})
