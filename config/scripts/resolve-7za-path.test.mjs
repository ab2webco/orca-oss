import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { legacy7zaRelativePath, resolve7zaPath } from './resolve-7za-path.mjs'

const projectRoot = resolve(import.meta.dirname, '../..')

// Why no real toolset here: app-builder-lib downloads it from GitHub releases on a
// cold cache, which turned unit shards red or wedged them whenever GitHub's CDN
// degraded (ORCA-1144). The real download is checked in resolve-7za-path.live.test.mjs.
function toolsetMustNotRun() {
  throw new Error('the unit run must not reach the 7za toolset download')
}

describe('7za path resolution for the Windows signing gates (#6487)', () => {
  let scratch
  let previousOverride

  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), 'orca 7za resolve '))
    previousOverride = process.env.ELECTRON_BUILDER_7ZIP_PATH
    delete process.env.ELECTRON_BUILDER_7ZIP_PATH
  })

  afterEach(() => {
    if (previousOverride === undefined) {
      delete process.env.ELECTRON_BUILDER_7ZIP_PATH
    } else {
      process.env.ELECTRON_BUILDER_7ZIP_PATH = previousOverride
    }
    rmSync(scratch, { recursive: true, force: true })
  })

  function fixtureFile(...segments) {
    const path = join(scratch, ...segments)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, 'fixture 7za')
    return path
  }

  // A project dir with no node_modules, so the legacy layout never matches by accident.
  function emptyProjectDir() {
    const dir = join(scratch, 'project')
    mkdirSync(dir, { recursive: true })
    return dir
  }

  // Why fixtures: 7zip-bin@5.2.0 ships mac/{arm64,x64}, win/{arm64,ia32,x64}
  // and linux/{arm,arm64,ia32,x64} — a `darwin/` or arch-collapsed guess
  // resolves to nothing, which is how the gate degraded silently in the first place.
  it.each([
    ['darwin', 'arm64', 'mac/arm64/7za'],
    ['darwin', 'x64', 'mac/x64/7za'],
    ['win32', 'x64', 'win/x64/7za.exe'],
    ['win32', 'ia32', 'win/ia32/7za.exe'],
    ['win32', 'arm64', 'win/arm64/7za.exe'],
    ['linux', 'x64', 'linux/x64/7za'],
    ['linux', 'arm64', 'linux/arm64/7za']
  ])('maps the %s/%s legacy layout to %s', (platform, arch, expected) => {
    expect(legacy7zaRelativePath(platform, arch).join('/')).toBe(
      `node_modules/7zip-bin/${expected}`
    )
  })

  it('prefers a real legacy binary over the downloaded toolset', async () => {
    const legacy = fixtureFile('project', ...legacy7zaRelativePath())
    await expect(
      resolve7zaPath(join(scratch, 'project'), {
        resolveToolset7za: toolsetMustNotRun
      })
    ).resolves.toBe(legacy)
  })

  it('prefers an explicit ELECTRON_BUILDER_7ZIP_PATH override', async () => {
    const override = fixtureFile('my7za')
    fixtureFile('project', ...legacy7zaRelativePath())
    process.env.ELECTRON_BUILDER_7ZIP_PATH = override
    await expect(
      resolve7zaPath(join(scratch, 'project'), {
        resolveToolset7za: toolsetMustNotRun
      })
    ).resolves.toBe(override)
  })

  it('falls back to the toolset when neither an override nor the legacy binary exists', async () => {
    const toolset = fixtureFile('toolset', 'bin', '7za')
    await expect(
      resolve7zaPath(emptyProjectDir(), {
        resolveToolset7za: async () => toolset
      })
    ).resolves.toBe(toolset)
  })

  // Why a directory and not a missing path: PowerShell's `Test-Path $7za` is true
  // for directories, so a folder-valued override would clear both the resolver's
  // check and the gate's, then fail as an opaque exec error mid-extraction.
  it('ignores an override that points at a directory', async () => {
    const toolset = fixtureFile('toolset', 'bin', '7za')
    process.env.ELECTRON_BUILDER_7ZIP_PATH = scratch
    await expect(
      resolve7zaPath(emptyProjectDir(), {
        resolveToolset7za: async () => toolset
      })
    ).resolves.toBe(toolset)
  })

  // Why: app-builder-lib reads the same env var and hard-fails on a stale value, so
  // the resolver must hide a dangling override from the toolset and restore it after.
  it('hides a dangling override from the toolset and restores it afterwards', async () => {
    const dangling = join(scratch, 'orca-7za-does-not-exist')
    const toolset = fixtureFile('toolset', 'bin', '7za')
    process.env.ELECTRON_BUILDER_7ZIP_PATH = dangling
    let seenByToolset = 'not called'
    const resolved = await resolve7zaPath(emptyProjectDir(), {
      resolveToolset7za: async () => {
        seenByToolset = process.env.ELECTRON_BUILDER_7ZIP_PATH
        return toolset
      }
    })
    expect(resolved).toBe(toolset)
    expect(seenByToolset).toBeUndefined()
    expect(process.env.ELECTRON_BUILDER_7ZIP_PATH).toBe(dangling)
  })

  it('restores a dangling override even when the toolset fails', async () => {
    const dangling = join(scratch, 'orca-7za-does-not-exist')
    process.env.ELECTRON_BUILDER_7ZIP_PATH = dangling
    await expect(
      resolve7zaPath(emptyProjectDir(), {
        resolveToolset7za: async () => {
          throw new Error('HTTPError: Response code 504 (Gateway Time-out)')
        }
      })
    ).rejects.toThrow('504')
    expect(process.env.ELECTRON_BUILDER_7ZIP_PATH).toBe(dangling)
  })

  it('rejects a toolset path that does not exist', async () => {
    const missing = join(scratch, 'toolset', 'bin', '7za')
    await expect(
      resolve7zaPath(emptyProjectDir(), {
        resolveToolset7za: async () => missing
      })
    ).rejects.toThrow(`app-builder-lib returned a 7za path that does not exist: ${missing}`)
  })

  // Why: app-builder-lib logs download progress to stdout, and the PowerShell gates
  // read the resolver's stdout as the single 7za path.
  it('diverts toolset download output from stdout to stderr', async () => {
    const toolset = fixtureFile('toolset', 'bin', '7za')
    const realStdoutWrite = process.stdout.write
    const realStderrWrite = process.stderr.write
    const stdout = []
    const stderr = []
    process.stdout.write = (chunk) => stdout.push(String(chunk)) > 0
    process.stderr.write = (chunk) => stderr.push(String(chunk)) > 0
    try {
      await resolve7zaPath(emptyProjectDir(), {
        resolveToolset7za: async () => {
          process.stdout.write('  • downloading 7zip-win-x64.tar.gz\n')
          return toolset
        }
      })
    } finally {
      process.stdout.write = realStdoutWrite
      process.stderr.write = realStderrWrite
    }
    expect(stdout).toEqual([])
    expect(stderr).toEqual(['  • downloading 7zip-win-x64.tar.gz\n'])
  })

  // Why concurrency: the stdout diversion patches a process-global function. A
  // naive save/restore lets the first finisher reinstate a still-diverting stub
  // as "the original", permanently swallowing stdout for the rest of the process.
  it('restores stdout after concurrent resolutions that finish out of order', async () => {
    const toolset = fixtureFile('toolset', 'bin', '7za')
    const projectDir = emptyProjectDir()
    const settleAfter = (ms) => () => new Promise((done) => setTimeout(() => done(toolset), ms))
    const before = process.stdout.write
    await Promise.all([
      resolve7zaPath(projectDir, { resolveToolset7za: settleAfter(30) }),
      resolve7zaPath(projectDir, { resolveToolset7za: settleAfter(10) }),
      resolve7zaPath(projectDir, { resolveToolset7za: settleAfter(20) })
    ])
    expect(process.stdout.write).toBe(before)
  })

  it('prints exactly one clean line the PowerShell gate can consume', () => {
    const override = fixtureFile('my7za')
    const result = spawnSync(process.execPath, ['config/scripts/resolve-7za-path.mjs'], {
      cwd: projectRoot,
      encoding: 'utf8',
      env: { ...process.env, ELECTRON_BUILDER_7ZIP_PATH: override },
      timeout: 30_000
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toBe(`${override}\n`)
  })

  // Why pin the job: the live check is the only place the real download is
  // exercised before a release, so dropping it from CI must fail here.
  it('runs the live toolset download check in the Windows packaging job', () => {
    // Why normalise: Windows checks the workflow out with CRLF endings.
    const workflow = readFileSync(join(projectRoot, '.github/workflows/pr.yml'), 'utf8').replaceAll(
      '\r\n',
      '\n'
    )
    const start = workflow.indexOf('\n  package_windows:\n')
    expect(start).toBeGreaterThan(-1)
    const nextJob = workflow.slice(start + 1).search(/\n {2}[a-z][\w-]*:\n/)
    const job = workflow.slice(start, nextJob === -1 ? undefined : start + 1 + nextJob)
    expect(job).toContain("ORCA_7ZA_LIVE_DOWNLOAD: '1'")
    expect(job).toContain('config/scripts/resolve-7za-path.live.test.mjs')
  })

  // Why: Windows runners check out with autocrlf, and Vitest cannot import a module
  // whose shebang ends in CRLF, so the live check failed to parse there (ORCA-1144).
  it('keeps the resolver checked out with LF endings on every platform', () => {
    const result = spawnSync(
      'git',
      ['check-attr', 'eol', '--', 'config/scripts/resolve-7za-path.mjs'],
      {
        cwd: projectRoot,
        encoding: 'utf8'
      }
    )

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('config/scripts/resolve-7za-path.mjs: eol: lf')
  })
})
