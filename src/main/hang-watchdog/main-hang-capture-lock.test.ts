import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import type * as NodeFs from 'node:fs'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  claimMainHangCapture,
  MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS,
  mainHangCaptureLockPath,
  passMainHangCapture,
  pruneLeftOverMainHangCaptureLocks,
  releaseMainHangCapture,
  type MainHangCaptureLock
} from './main-hang-capture-lock'

// Why a module mock: a volume without hard links, or another process acting between two calls, cannot be made on demand.
const fsHooks = vi.hoisted(() => ({
  noHardLinks: false,
  beforeRename: null as ((from: string, to: string) => void) | null,
  afterRename: null as ((from: string, to: string) => void) | null,
  afterRead: null as ((path: string) => void) | null
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>()
  const mocked = {
    ...actual,
    linkSync: (existing: NodeFs.PathLike, newPath: NodeFs.PathLike): void => {
      if (fsHooks.noHardLinks) {
        throw Object.assign(new Error(`ENOTSUP: link '${String(newPath)}'`), { code: 'ENOTSUP' })
      }
      actual.linkSync(existing, newPath)
    },
    renameSync: (from: NodeFs.PathLike, to: NodeFs.PathLike): void => {
      fsHooks.beforeRename?.(String(from), String(to))
      actual.renameSync(from, to)
      fsHooks.afterRename?.(String(from), String(to))
    },
    readFileSync: ((path: NodeFs.PathOrFileDescriptor, options?: unknown) => {
      const text = actual.readFileSync(path, options as BufferEncoding)
      fsHooks.afterRead?.(String(path))
      return text
    }) as typeof actual.readFileSync
  }
  return { ...mocked, default: mocked }
})

describe('main hang capture lock', () => {
  let dir: string
  let lockPath: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'hang-lock-'))
    lockPath = mainHangCaptureLockPath(join(dir, 'logs'), 633)
  })
  afterEach(() => {
    fsHooks.noHardLinks = false
    fsHooks.beforeRename = null
    fsHooks.afterRename = null
    fsHooks.afterRead = null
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

  // ORCA-1820 C-b: the release checks the lock again as it removes it, not only when it reads it.
  it('a release never removes a lock that another claimant made between its read and its removal', () => {
    claimMainHangCapture(lockPath, lock('a.txt'), alive)
    fsHooks.afterRead = (path) => {
      if (path === lockPath) {
        fsHooks.afterRead = null
        writeFileSync(lockPath, JSON.stringify(lock('b.txt', 200)))
      }
    }
    releaseMainHangCapture(lockPath, 'a.txt')
    expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('b.txt')
  })

  // ORCA-1820 C-f: a lock nobody can read used to make every claim throw, so it never expired.
  it('treats a lock it cannot read as held for a moment, then takes it over, and never throws', () => {
    mkdirSync(dirname(lockPath), { recursive: true })
    writeFileSync(lockPath, 'not a lock')
    chmodSync(lockPath, 0o000)
    expect(claimMainHangCapture(lockPath, lock('b.txt'), alive)).toEqual({
      claimed: false,
      holder: null
    })
    const past = new Date(Date.now() - 60_000)
    utimesSync(lockPath, past, past)
    expect(claimMainHangCapture(lockPath, lock('b.txt'), alive)).toEqual({ claimed: true })
    expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('b.txt')
  })

  // ORCA-1820 C-c: a prune that runs while a claim takes over a stale lock must neither throw nor let a second claim in.
  it('claims a stale lock without throwing while a prune runs at every step of the takeover', () => {
    const DEAD = 4242
    claimMainHangCapture(lockPath, lock('stale.txt', DEAD), alive)
    const old = new Date(Date.now() - 10 * 60_000)
    utimesSync(lockPath, old, old)
    const deadOwner = { now: () => Date.now(), isAlive: (pid: number) => pid !== DEAD }
    let pruning = false
    const prune = (): void => {
      if (!pruning) {
        pruning = true
        pruneLeftOverMainHangCaptureLocks(dirname(lockPath), deadOwner)
        pruning = false
      }
    }
    fsHooks.afterRename = prune
    fsHooks.afterRead = prune
    expect(claimMainHangCapture(lockPath, lock('a.txt'), deadOwner)).toEqual({ claimed: true })
    fsHooks.afterRename = null
    fsHooks.afterRead = null
    expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('a.txt')
    expect(readdirSync(dirname(lockPath))).toEqual(['main-hang-633-capture.lock'])
  })

  it('prunes scratch files older than any capture, never one a claim is still using', () => {
    mkdirSync(dirname(lockPath), { recursive: true })
    const oldScratch = `${lockPath}.4242-1.new`
    const freshScratch = `${lockPath}.4242-2.aside`
    writeFileSync(oldScratch, '{}')
    writeFileSync(freshScratch, '{}')
    const old = new Date(Date.now() - MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS - 1_000)
    utimesSync(oldScratch, old, old)
    pruneLeftOverMainHangCaptureLocks(dirname(lockPath), alive)
    expect(readdirSync(dirname(lockPath))).toEqual(['main-hang-633-capture.lock.4242-2.aside'])
  })

  // ORCA-1820 C2: deleting the stale lock by path deleted the lock the other claimant had just made.
  // MF1: without hard links, the changed lock was never put back, so both claimants won.
  describe.each([
    ['with hard links', false],
    ['without hard links', true]
  ])('two claimants taking over the same stale lock, %s', (_name, noHardLinks) => {
    beforeEach(() => {
      fsHooks.noHardLinks = noHardLinks
    })
    const DEAD = 4242
    const staleLock = (): void => {
      claimMainHangCapture(lockPath, lock('stale.txt', DEAD), alive)
    }

    it('never both win when one takes over between the other reading and removing it', () => {
      staleLock()
      let first: ReturnType<typeof claimMainHangCapture> | null = null
      const second = claimMainHangCapture(lockPath, lock('b.txt', 200), {
        now: () => Date.now(),
        // Why: runs after the second claimant read the stale lock and before it removes it.
        isAlive: (pid) => {
          if (pid === DEAD && first === null) {
            first = claimMainHangCapture(lockPath, lock('a.txt', 100), {
              now: () => Date.now(),
              isAlive: (other) => other !== DEAD
            })
          }
          return pid !== DEAD
        }
      })
      expect(first).toEqual({ claimed: true })
      expect(second).toEqual({
        claimed: false,
        holder: expect.objectContaining({ reportPath: 'a.txt', ownerPid: 100 })
      })
      expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('a.txt')
      expect(readdirSync(join(dir, 'logs'))).toEqual(['main-hang-633-capture.lock'])
    })

    // A third claimant used to win while a late remover held the fresh lock set aside (C-a).
    it('never lets a third claimant in while a late taker acts on the lock another just made', () => {
      staleLock()
      const winners: string[] = []
      const claim = (reportPath: string, ownerPid: number): void => {
        const result = claimMainHangCapture(lockPath, lock(reportPath, ownerPid), {
          now: () => Date.now(),
          isAlive: (pid) => pid !== DEAD
        })
        if (result.claimed) {
          winners.push(reportPath)
        }
      }
      let thirdClaiming = false
      // Why: after every rename and read the late taker makes, a third claimant tries its luck.
      const third = (): void => {
        if (!thirdClaiming) {
          thirdClaiming = true
          claim('c.txt', 300)
          thirdClaiming = false
        }
      }
      let taken = false
      const late = claimMainHangCapture(lockPath, lock('a.txt', 100), {
        now: () => Date.now(),
        isAlive: (pid) => {
          if (pid === DEAD && !taken) {
            taken = true
            claim('b.txt', 200)
            fsHooks.afterRename = third
            fsHooks.afterRead = third
          }
          return pid !== DEAD
        }
      })
      fsHooks.afterRename = null
      fsHooks.afterRead = null
      expect(late.claimed).toBe(false)
      expect(winners).toEqual(['b.txt'])
      expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('b.txt')
      expect(readdirSync(join(dir, 'logs'))).toEqual(['main-hang-633-capture.lock'])
    })

    it('takes over past a takeover file a crashed claimant left, but never past a live one', () => {
      staleLock()
      const staleText = readFileSync(lockPath, 'utf8')
      const key = createHash('sha256').update(staleText).digest('hex').slice(0, 16)
      const takeoverFile = (index: number, ownerPid: number): string => {
        const path = `${lockPath}.${key}-${index}.takeover`
        writeFileSync(path, JSON.stringify({ ownerPid, reportPath: '', startedAt: Date.now() }))
        return path
      }
      const LIVE = 777
      takeoverFile(0, LIVE)
      const deadOwner = { now: () => Date.now(), isAlive: (pid: number) => pid !== DEAD }
      expect(claimMainHangCapture(lockPath, lock('a.txt', 100), deadOwner).claimed).toBe(false)
      expect(readFileSync(lockPath, 'utf8')).toBe(staleText)
      takeoverFile(0, DEAD)
      takeoverFile(1, DEAD)
      expect(claimMainHangCapture(lockPath, lock('a.txt', 100), deadOwner)).toEqual({
        claimed: true
      })
      expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('a.txt')
      expect(readdirSync(join(dir, 'logs'))).toEqual(['main-hang-633-capture.lock'])
    })

    it("keeps a crashed claimant's takeover file when a takeover fails to write, so a third claimant stays out", () => {
      staleLock()
      const key = createHash('sha256')
        .update(readFileSync(lockPath, 'utf8'))
        .digest('hex')
        .slice(0, 16)
      const CRASHED = 5151
      writeFileSync(
        `${lockPath}.${key}-0.takeover`,
        JSON.stringify({ ownerPid: CRASHED, reportPath: '', startedAt: Date.now() })
      )
      const owners = {
        now: () => Date.now(),
        isAlive: (pid: number) => pid !== DEAD && pid !== CRASHED
      }
      const winners: string[] = []
      const claim = (reportPath: string, ownerPid: number, deps = owners): void => {
        if (claimMainHangCapture(lockPath, lock(reportPath, ownerPid), deps).claimed) {
          winners.push(reportPath)
        }
      }
      let failedWrite: unknown = null
      let crashedSeen = false
      claim('y.txt', 200, {
        now: () => Date.now(),
        // Why: runs after Y found index 0 dead and before it takes index 1.
        isAlive: (pid) => {
          if (pid === CRASHED && !crashedSeen) {
            crashedSeen = true
            fsHooks.beforeRename = (_from, to) => {
              if (to === lockPath) {
                fsHooks.beforeRename = null
                throw Object.assign(new Error('ENOSPC: no space left'), { code: 'ENOSPC' })
              }
            }
            try {
              claim('w.txt', 400)
            } catch (error) {
              failedWrite = error
            }
            // Why: Z tries right after Y re-reads the lock under its takeover file.
            fsHooks.afterRead = (path) => {
              if (path === lockPath) {
                fsHooks.afterRead = null
                claim('z.txt', 300)
              }
            }
          }
          return owners.isAlive(pid)
        }
      })
      expect(failedWrite).toMatchObject({ code: 'ENOSPC' })
      expect(winners).toEqual(['y.txt'])
      expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('y.txt')
      expect(readdirSync(join(dir, 'logs'))).toEqual(['main-hang-633-capture.lock'])
    })

    it('prunes takeover files only once the lock they name is gone', () => {
      staleLock()
      const key = createHash('sha256')
        .update(readFileSync(lockPath, 'utf8'))
        .digest('hex')
        .slice(0, 16)
      const current = `main-hang-633-capture.lock.${key}-0.takeover`
      const spent = 'main-hang-633-capture.lock.0123456789abcdef-0.takeover'
      writeFileSync(join(dir, 'logs', current), JSON.stringify(lock('', DEAD)))
      writeFileSync(join(dir, 'logs', spent), JSON.stringify(lock('', DEAD)))
      pruneLeftOverMainHangCaptureLocks(join(dir, 'logs'), alive)
      expect(readdirSync(join(dir, 'logs')).sort()).toEqual(['main-hang-633-capture.lock', current])
    })

    it('one wins when the other already took it over before it looked', () => {
      staleLock()
      const deadOwner = { now: () => Date.now(), isAlive: (pid: number) => pid !== DEAD }
      expect(claimMainHangCapture(lockPath, lock('a.txt', 100), deadOwner).claimed).toBe(true)
      expect(claimMainHangCapture(lockPath, lock('b.txt', 200), deadOwner).claimed).toBe(false)
    })

    it('a release never removes a lock that another claimant made after it read', () => {
      claimMainHangCapture(lockPath, lock('a.txt'), alive)
      writeFileSync(lockPath, JSON.stringify(lock('b.txt', 200)))
      releaseMainHangCapture(lockPath, 'a.txt')
      expect(JSON.parse(readFileSync(lockPath, 'utf8')).reportPath).toBe('b.txt')
    })
  })

  const raceAcrossProcesses = async (): Promise<string[]> => {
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
    return Promise.all(runs)
  }

  it('across separate processes that claim at the same moment, exactly one wins', async () => {
    const results = await raceAcrossProcesses()
    expect(results.filter((result) => result === 'true')).toHaveLength(1)
    expect(results.filter((result) => result === 'false')).toHaveLength(4)
  }, 30_000)

  it('across separate processes taking over a stale lock at the same moment, exactly one wins', async () => {
    claimMainHangCapture(
      lockPath,
      { ...lock('stale.txt'), startedAt: Date.now() - 10 * 60_000 },
      alive
    )
    const results = await raceAcrossProcesses()
    expect(results.filter((result) => result === 'true')).toHaveLength(1)
    expect(results.filter((result) => result === 'false')).toHaveLength(4)
  }, 30_000)
})
