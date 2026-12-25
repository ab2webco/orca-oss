import {
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { mainHangRecordPrefix } from '../../shared/main-hang-record'

// Why: a record's whole time budget (MAIN_HANG_RECORD_BUDGET_MS, 60 s) ends well inside it; an older lock is left over.
export const MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS = 90_000
// Why: a lock file that does not parse (a crash, a full disk) still counts as held for a moment.
const UNREADABLE_LOCK_GRACE_MS = 5_000
const LOCK_NAME = /^main-hang-\d+-capture\.lock$/
const SCRATCH_NAME = /^main-hang-\d+-capture\.lock\..+\.(?:new|aside)$/
const NO_HARD_LINK_CODES = new Set(['ENOTSUP', 'ENOSYS', 'EPERM'])

export type MainHangCaptureLock = { ownerPid: number; reportPath: string; startedAt: number }

export type MainHangCaptureClaim =
  | { claimed: true }
  /** holder is null when the lock in the way does not parse. */
  | { claimed: false; holder: MainHangCaptureLock | null }

export type MainHangCaptureLockDeps = {
  isAlive: (pid: number) => boolean
  now: () => number
}

export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export const defaultMainHangCaptureLockDeps: MainHangCaptureLockDeps = {
  isAlive: isPidAlive,
  now: () => Date.now()
}

/** One lock per stalled pid, next to its records, shared by the watchdog and every CLI process. */
export function mainHangCaptureLockPath(recordDir: string, pid: number): string {
  return join(recordDir, `${mainHangRecordPrefix(pid)}capture.lock`)
}

let scratchSequence = 0
function scratchPath(lockPath: string, kind: 'new' | 'aside'): string {
  scratchSequence += 1
  return `${lockPath}.${process.pid}-${scratchSequence}.${kind}`
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code
}

/**
 * The lock's text, or null once nobody holds it. Why '' when it cannot be read: such a lock parses as
 * unreadable and expires after its grace, instead of making every claim throw (ORCA-1820 C-f).
 */
function readLockText(lockPath: string): string | null {
  try {
    return readFileSync(lockPath, 'utf8')
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? null : ''
  }
}

function parseLock(text: string | null): MainHangCaptureLock | null {
  try {
    const value = JSON.parse(text ?? '') as Partial<MainHangCaptureLock>
    return Number.isInteger(value.ownerPid) &&
      typeof value.reportPath === 'string' &&
      Number.isFinite(value.startedAt)
      ? (value as MainHangCaptureLock)
      : null
  } catch {
    return null
  }
}

function readLock(lockPath: string): MainHangCaptureLock | null {
  return parseLock(readLockText(lockPath))
}

/** Creates the lock holding text, or returns false when one exists; nobody ever reads it half written. */
function createLock(lockPath: string, text: string): boolean {
  const scratch = scratchPath(lockPath, 'new')
  writeFileSync(scratch, text, { flag: 'wx' })
  try {
    linkSync(scratch, lockPath)
    return true
  } catch (error) {
    if (errorCode(error) === 'EEXIST') {
      return false
    }
    if (!NO_HARD_LINK_CODES.has(errorCode(error) ?? '')) {
      throw error
    }
  } finally {
    rmSync(scratch, { force: true })
  }
  // Why: a volume without hard links still gets an exclusive create, written in a second step.
  try {
    writeFileSync(lockPath, text, { flag: 'wx' })
    return true
  } catch (error) {
    if (errorCode(error) === 'EEXIST') {
      return false
    }
    throw error
  }
}

function replaceLock(lockPath: string, text: string): void {
  const scratch = scratchPath(lockPath, 'new')
  writeFileSync(scratch, text, { flag: 'wx' })
  try {
    renameSync(scratch, lockPath)
  } finally {
    rmSync(scratch, { force: true })
  }
}

/**
 * Removes the lock only while it still reads `expected`. Why: deleting by path after a read would
 * delete a lock another claimant created in between, and then both would capture (ORCA-1820 C2).
 * The rename is atomic, so only one remover gets the file; a lock that changed is put back.
 */
function removeLockIfUnchanged(lockPath: string, expected: string): boolean {
  const aside = scratchPath(lockPath, 'aside')
  try {
    renameSync(lockPath, aside)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return false
    }
    throw error
  }
  try {
    const current = readLockText(aside)
    if (current === expected) {
      return true
    }
    // Why: null means a prune took the scratch file mid-takeover; the path is free again either way.
    if (current !== null) {
      // Why createLock: it works without hard links too (ORCA-1820 MF1), and leaves a newer claim standing.
      createLock(lockPath, current)
    }
    return false
  } finally {
    rmSync(aside, { force: true })
  }
}

function lockAgeMs(lockPath: string, now: number): number {
  try {
    return now - statSync(lockPath).mtimeMs
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

function isLeftOver(
  lockPath: string,
  holder: MainHangCaptureLock | null,
  deps: MainHangCaptureLockDeps
): boolean {
  const now = deps.now()
  if (!holder) {
    return lockAgeMs(lockPath, now) > UNREADABLE_LOCK_GRACE_MS
  }
  return (
    !deps.isAlive(holder.ownerPid) || now - holder.startedAt > MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS
  )
}

/**
 * Claims the capture of one stalled pid. With adopt, a lock naming the same record is taken over:
 * the detached capture a CLI process starts runs under the lock that process claimed for it.
 */
export function claimMainHangCapture(
  lockPath: string,
  lock: MainHangCaptureLock,
  deps: MainHangCaptureLockDeps = defaultMainHangCaptureLockDeps,
  adopt = false
): MainHangCaptureClaim {
  mkdirSync(dirname(lockPath), { recursive: true })
  const text = JSON.stringify(lock)
  let holder: MainHangCaptureLock | null = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (createLock(lockPath, text)) {
      return { claimed: true }
    }
    const held = readLockText(lockPath)
    if (held === null) {
      continue
    }
    holder = parseLock(held)
    if (adopt && holder?.reportPath === lock.reportPath) {
      replaceLock(lockPath, text)
      return { claimed: true }
    }
    if (!isLeftOver(lockPath, holder, deps)) {
      return { claimed: false, holder }
    }
    // Why: a capture whose process died must not block the next one.
    removeLockIfUnchanged(lockPath, held)
  }
  return { claimed: false, holder: readLock(lockPath) ?? holder }
}

/** Hands the lock to another process (the detached capture), if it still names this record. */
export function passMainHangCapture(lockPath: string, reportPath: string, ownerPid: number): void {
  const holder = readLock(lockPath)
  if (holder?.reportPath === reportPath) {
    replaceLock(lockPath, JSON.stringify({ ...holder, ownerPid }))
  }
}

export function releaseMainHangCapture(lockPath: string, reportPath: string): void {
  const held = readLockText(lockPath)
  if (held !== null && parseLock(held)?.reportPath === reportPath) {
    removeLockIfUnchanged(lockPath, held)
  }
}

/** Removes locks a crashed capture left in the record folder, and scratch files older than any capture. */
export function pruneLeftOverMainHangCaptureLocks(
  recordDir: string,
  deps: MainHangCaptureLockDeps = defaultMainHangCaptureLockDeps
): void {
  for (const name of readdirSync(recordDir)) {
    const path = join(recordDir, name)
    try {
      if (SCRATCH_NAME.test(name)) {
        if (lockAgeMs(path, deps.now()) > MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS) {
          rmSync(path, { force: true })
        }
      } else if (LOCK_NAME.test(name)) {
        const held = readLockText(path)
        if (held !== null && isLeftOver(path, parseLock(held), deps)) {
          removeLockIfUnchanged(path, held)
        }
      }
    } catch {
      // Why: pruning is housekeeping; one unreadable file must not stop the rest.
    }
  }
}
