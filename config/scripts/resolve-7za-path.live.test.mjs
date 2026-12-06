import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { resolve7zaPath } from './resolve-7za-path.mjs'

const projectRoot = resolve(import.meta.dirname, '../..')

// Why gated: these download app-builder's 7za toolset from GitHub releases, so in
// the unit shards they went red or hung whenever GitHub's CDN degraded (ORCA-1144).
// The `package (windows)` job sets the flag: it runs on the signing gates' runner
// image and already depends on electron-builder's GitHub downloads.
const liveDownload = process.env.ORCA_7ZA_LIVE_DOWNLOAD === '1'

describe.skipIf(!liveDownload)('7za toolset download the Windows signing gates use (#6487)', () => {
  it('resolves an executable 7za that can extract an archive', async () => {
    const path7za = await resolve7zaPath(projectRoot)
    expect(existsSync(path7za)).toBe(true)

    const scratch = mkdtempSync(join(tmpdir(), 'orca 7za resolve '))
    try {
      const payloadDir = join(scratch, 'payload')
      mkdirSync(payloadDir, { recursive: true })
      writeFileSync(join(payloadDir, 'Orca.exe'), 'not-a-real-pe')

      const archive = join(scratch, 'bundle.7z')
      const created = spawnSync(path7za, ['a', archive, payloadDir], { encoding: 'utf8' })
      expect(created.status).toBe(0)

      const outDir = join(scratch, 'out')
      const extracted = spawnSync(path7za, ['x', archive, `-o${outDir}`, '-y'], {
        encoding: 'utf8'
      })
      expect(extracted.status).toBe(0)
      expect(existsSync(join(outDir, 'payload', 'Orca.exe'))).toBe(true)
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }, 120_000)

  // Why a subprocess: app-builder-lib memoises the resolved toolset, so an in-process
  // assertion passes on the cached value even when a dangling override would abort a
  // cold release runner.
  it('ignores an override that points at a missing file, in a cold process', () => {
    const dangling = join(tmpdir(), 'orca-7za-does-not-exist')
    const result = spawnSync(process.execPath, ['config/scripts/resolve-7za-path.mjs'], {
      cwd: projectRoot,
      encoding: 'utf8',
      env: { ...process.env, ELECTRON_BUILDER_7ZIP_PATH: dangling },
      timeout: 120_000
    })

    expect(result.stderr ?? '').not.toContain('does not exist')
    expect(result.status).toBe(0)
    const resolved = result.stdout.trim()
    expect(resolved).not.toBe(dangling)
    expect(existsSync(resolved)).toBe(true)
  }, 120_000)

  // Why a cold cache with VITEST unset: app-builder-lib prints download
  // progress to stdout, and builder-util suppresses that logging under Vitest —
  // so an inherited VITEST makes this exact failure invisible. `$7za = (node
  // ...).Trim()` would otherwise receive two lines and the gate would break on
  // any runner whose toolset cache was evicted or repaired.
  it('keeps stdout to one path even when the toolset cache is cold', () => {
    const cache = mkdtempSync(join(tmpdir(), 'orca 7za cold cache '))
    try {
      const { VITEST: _vitest, ...envWithoutVitest } = process.env
      const result = spawnSync(process.execPath, ['config/scripts/resolve-7za-path.mjs'], {
        cwd: projectRoot,
        encoding: 'utf8',
        env: { ...envWithoutVitest, ELECTRON_BUILDER_CACHE: cache },
        timeout: 300_000
      })

      expect(result.status).toBe(0)
      const lines = result.stdout.trimEnd().split('\n')
      expect(lines).toHaveLength(1)
      expect(existsSync(lines[0])).toBe(true)
    } finally {
      rmSync(cache, { recursive: true, force: true })
    }
  }, 300_000)
})
