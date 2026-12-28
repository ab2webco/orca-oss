import { createHash, randomUUID } from 'node:crypto'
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
// Why aside: builds before the takeover files set a lock aside under that name.
const SCRATCH_NAME = /^main-hang-\d+-capture\.lock\..+\.(?:new|aside)$/
const TAKEOVER_NAME = /^(main-hang-\d+-capture\.lock)\.([0-9a-f]{16})-\d+\.takeover$/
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
function scratchPath(lockPath: string): string {
  scratchSequence += 1
  return `${lockPath}.${process.pid}-${scratchSequence}.new`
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

// Why a nonce: no lock text ever comes back once changed, so a takeover file of an old text stays spent.
function lockText(lock: MainHangCaptureLock): string {
  return JSON.stringify({ ...lock, nonce: randomUUID() })
}

function parseLock(text: string | null): MainHangCaptureLock | null {
  try {
    const { ownerPid, reportPath, startedAt } = JSON.parse(
      text ?? ''
    ) as Partial<MainHangCaptureLock>
    return typeof ownerPid === 'number' &&
      Number.isInteger(ownerPid) &&
      typeof reportPath === 'string' &&
      typeof startedAt === 'number' &&
      Number.isFinite(startedAt)
      ? { ownerPid, reportPath, startedAt }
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
  const scratch = scratchPath(lockPath)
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
  const scratch = scratchPath(lockPath)
  writeFileSync(scratch, text, { flag: 'wx' })
  try {
    renameSync(scratch, lockPath)
  } finally {
    rmSync(scratch, { force: true })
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

function versionKey(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

function takeoverPath(lockPath: string, key: string, index: number): string {
  return `${lockPath}.${key}-${index}.takeover`
}

/**
 * Wins the one right to change the lock from the text `key` names, or returns null while a live process
 * has it. Why never delete a dead claimant's file here: a second remover could delete a live one with
 * it; the next index is free instead, and the files go once that text is gone. Limit: a live holder
 * stalled past the max age counts as left over, so a second holder can act on the same text.
 */
function claimTakeover(
  lockPath: string,
  key: string,
  deps: MainHangCaptureLockDeps
): number | null {
  const text = lockText({ ownerPid: process.pid, reportPath: '', startedAt: deps.now() })
  for (let index = 0; ; index += 1) {
    const path = takeoverPath(lockPath, key, index)
    if (createLock(path, text)) {
      return index
    }
    const held = readLockText(path)
    if (held === null || !isLeftOver(path, parseLock(held), deps)) {
      return null
    }
  }
}

/**
 * Changes the lock from `expected` to `next` (or removes it when next is null), only if it still reads
 * `expected`. Why in place: a lock moved off its path even for a moment let a third claimant in
 * (ORCA-1820 C-a), and a delete after a read deleted a newer claim (C2).
 */
function changeLockIfUnchanged(
  lockPath: string,
  expected: string,
  next: string | null,
  deps: MainHangCaptureLockDeps
): boolean {
  const key = versionKey(expected)
  const index = claimTakeover(lockPath, key, deps)
  if (index === null) {
    return false
  }
  let changed = false
  try {
    if (readLockText(lockPath) !== expected) {
      return false
    }
    if (next === null) {
      rmSync(lockPath, { force: true })
    } else {
      replaceLock(lockPath, next)
    }
    changed = true
    return true
  } finally {
    // Why: once `expected` is replaced every takeover file of it is spent; before that, even after a
    // failed write, only ours is ours.
    for (let spent = changed ? 0 : index; spent <= index; spent += 1) {
      rmSync(takeoverPath(lockPath, key, spent), { force: true })
    }
  }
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
  const text = lockText(lock)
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
    const adopting = adopt && holder?.reportPath === lock.reportPath
    // Why: a capture whose process died must not block the next one.
    if (!adopting && !isLeftOver(lockPath, holder, deps)) {
      return { claimed: false, holder }
    }
    if (changeLockIfUnchanged(lockPath, held, text, deps)) {
      return { claimed: true }
    }
  }
  return { claimed: false, holder: readLock(lockPath) ?? holder }
}

/**
 * Hands the lock to another process (the detached capture), if it still names this record. Why no
 * takeover file: the only other writer of this live lock is that capture adopting it, with the same
 * owner, and making it wait on this pass could leave it without the lock.
 */
export function passMainHangCapture(lockPath: string, reportPath: string, ownerPid: number): void {
  const holder = readLock(lockPath)
  if (holder?.reportPath === reportPath) {
    replaceLock(lockPath, lockText({ ...holder, ownerPid }))
  }
}

export function releaseMainHangCapture(
  lockPath: string,
  reportPath: string,
  deps: MainHangCaptureLockDeps = defaultMainHangCaptureLockDeps
): void {
  const held = readLockText(lockPath)
  if (held !== null && parseLock(held)?.reportPath === reportPath) {
    changeLockIfUnchanged(lockPath, held, null, deps)
  }
}

/** A takeover file is spent once the lock text it names is gone; an unreadable lock tells nothing. */
function isSpentTakeover(recordDir: string, match: RegExpExecArray): boolean {
  const current = readLockText(join(recordDir, match[1]))
  return current === null || (current !== '' && versionKey(current) !== match[2])
}

/**
 * Removes locks a crashed capture left in the record folder, takeover files of lock texts that are
 * gone, and scratch files older than any capture.
 */
export function pruneLeftOverMainHangCaptureLocks(
  recordDir: string,
  deps: MainHangCaptureLockDeps = defaultMainHangCaptureLockDeps
): void {
  for (const name of readdirSync(recordDir)) {
    const path = join(recordDir, name)
    try {
      const takeover = TAKEOVER_NAME.exec(name)
      if (takeover) {
        if (isSpentTakeover(recordDir, takeover)) {
          rmSync(path, { force: true })
        }
      } else if (SCRATCH_NAME.test(name)) {
        if (lockAgeMs(path, deps.now()) > MAIN_HANG_CAPTURE_LOCK_MAX_AGE_MS) {
          rmSync(path, { force: true })
        }
      } else if (LOCK_NAME.test(name)) {
        const held = readLockText(path)
        if (held !== null && isLeftOver(path, parseLock(held), deps)) {
          changeLockIfUnchanged(path, held, null, deps)
        }
      }
    } catch {
      // Why: pruning is housekeeping; one unreadable file must not stop the rest.
    }
  }
}
