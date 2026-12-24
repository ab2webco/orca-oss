import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  claimMainHangCapture,
  mainHangCaptureLockPath,
  passMainHangCapture,
  releaseMainHangCapture,
  type MainHangCaptureLock
} from './main-hang-capture-lock'

describe('main hang capture lock', () => {
  let dir: string
  let lockPath: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'hang-lock-'))
    lockPath = mainHangCaptureLockPath(join(dir, 'logs'), 633)
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const lock = (reportPath: string, ownerPid = 100): MainHangCaptureLock => ({
    ownerPid,
    reportPath,
    startedAt: Date.now()
  })
  const alive = { isAlive: () => true, now: () => Date.now() }

  it('lets one claimant in and tells the next which record it writes', () => {
    expect(claimMainHangCapture(lockPath, lock('a.txt'), alive)).toEqual({ claimed: true })
    expect(claimMainHangCapture(lockPath, lock('b.txt', 200), alive)).toEqual({
      claimed: false,
      holder: expect.objectContaining({ reportPath: 'a.txt', ownerPid: 100 })
    })
  })

  it('never adopts a lock for the same record unless asked, so same-millisecond requests stay one', () => {
    claimMainHangCapture(lockPath, lock('a.txt'), alive)
    expect(claimMainHangCapture(lockPath, lock('a.txt', 200), alive).claimed).toBe(false)
    expect(claimMainHangCapture(lockPath, lock('a.txt', 300), alive, true).claimed).toBe(true)
    expect(JSON.parse(readFileSync(lockPath, 'utf8')).ownerPid).toBe(300)
  })

  it('treats a lock that is still being written as held, but not for long', () => {
    claimMainHangCapture(lockPath, lock('a.txt'), alive)
    writeFileSync(lockPath, '')
    expect(claimMainHangCapture(lockPath, lock('b.txt'), alive)).toEqual({
      claimed: false,
      holder: null
    })
    const later = { isAlive: () => true, now: () => Date.now() + 60_000 }
    expect(claimMainHangCapture(lockPath, lock('b.txt'), later).claimed).toBe(true)
  })

  it('passes the lock on and releases only its own record', () => {
    claimMainHangCapture(lockPath, lock('a.txt'), alive)
    passMainHangCapture(lockPath, 'b.txt', 999)
    expect(JSON.parse(readFileSync(lockPath, 'utf8')).ownerPid).toBe(100)
    passMainHangCapture(lockPath, 'a.txt', 999)
    expect(JSON.parse(readFileSync(lockPath, 'utf8')).ownerPid).toBe(999)
    releaseMainHangCapture(lockPath, 'b.txt')
    expect(existsSync(lockPath)).toBe(true)
    releaseMainHangCapture(lockPath, 'a.txt')
    expect(existsSync(lockPath)).toBe(false)
  })

  it('across separate processes that claim at the same moment, exactly one wins', async () => {
    const bundle = join(dir, 'lock.cjs')
    await build({
      entryPoints: [join(process.cwd(), 'src/main/hang-watchdog/main-hang-capture-lock.ts')],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent'
    })
    // Why: every claimant is up before startAt and alive until well after, as in a real stall.
    const startAt = Date.now() + 2_000
    const script = `
const { claimMainHangCapture } = require(${JSON.stringify(bundle)})
const [lockPath, startAt] = process.argv.slice(1)
while (Date.now() < Number(startAt)) {}
const result = claimMainHangCapture(lockPath, {
  ownerPid: process.pid,
  reportPath: 'record-' + process.pid + '.txt',
  startedAt: Date.now()
})
process.stdout.write(String(result.claimed))
setTimeout(() => {}, Number(startAt) + 4000 - Date.now())
`
    const runs = Array.from(
      { length: 5 },
      () =>
        new Promise<string>((resolve, reject) => {
          const child = spawn(process.execPath, ['-e', script, lockPath, String(startAt)])
          let out = ''
          child.stdout.on('data', (chunk: Buffer) => {
            out += chunk.toString()
          })
          child.on('error', reject)
          child.on('close', () => resolve(out))
        })
    )
    const results = await Promise.all(runs)
    expect(results.filter((result) => result === 'true')).toHaveLength(1)
    expect(results.filter((result) => result === 'false')).toHaveLength(4)
  }, 30_000)
})
