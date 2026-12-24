import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { mainHangRecordPrefix } from '../../shared/main-hang-record'

// Why: ps (30 s), the progress readings and sample (30 s) fit well inside it; an older lock is left over.
export const MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS = 90_000
// Why: the 'wx' create and its write are two steps, so a just-created lock can read as empty.
const UNREADABLE_LOCK_GRACE_MS = 5_000

export type MainHangCaptureLock = { ownerPid: number; reportPath: string; startedAt: number }

export type MainHangCaptureClaim =
  | { claimed: true }
  /** holder is null while the winner has created the lock but not yet written it. */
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

function readLock(lockPath: string): MainHangCaptureLock | null {
  try {
    const value = JSON.parse(readFileSync(lockPath, 'utf8')) as Partial<MainHangCaptureLock>
    return Number.isInteger(value.ownerPid) &&
      typeof value.reportPath === 'string' &&
      Number.isFinite(value.startedAt)
      ? (value as MainHangCaptureLock)
      : null
  } catch {
    return null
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
  let holder: MainHangCaptureLock | null = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(lockPath, JSON.stringify(lock), { flag: 'wx' })
      return { claimed: true }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error
      }
    }
    holder = readLock(lockPath)
    if (adopt && holder?.reportPath === lock.reportPath) {
      writeFileSync(lockPath, JSON.stringify(lock))
      return { claimed: true }
    }
    if (!isLeftOver(lockPath, holder, deps)) {
      return { claimed: false, holder }
    }
    // Why: a capture whose process died must not block the next one.
    rmSync(lockPath, { force: true })
  }
  return { claimed: false, holder: readLock(lockPath) ?? holder }
}

/** Hands the lock to another process (the detached capture), if it still names this record. */
export function passMainHangCapture(lockPath: string, reportPath: string, ownerPid: number): void {
  const holder = readLock(lockPath)
  if (holder?.reportPath === reportPath) {
    writeFileSync(lockPath, JSON.stringify({ ...holder, ownerPid }))
  }
}

export function releaseMainHangCapture(lockPath: string, reportPath: string): void {
  if (readLock(lockPath)?.reportPath === reportPath) {
    rmSync(lockPath, { force: true })
  }
}
