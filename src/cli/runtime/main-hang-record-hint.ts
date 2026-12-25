import { spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  MAIN_HANG_RECORD_DEFERRED_LINE,
  MAIN_HANG_RECORD_DIR,
  MAIN_HANG_RECORD_RESOLVED_LINE,
  MAIN_HANG_RECORD_TIMEOUT_MS,
  mainHangRecordPath,
  mainHangRecordPrefix
} from '../../shared/main-hang-record'
import type { RuntimeMetadata } from '../../shared/runtime-bootstrap'
import {
  claimMainHangCapture,
  isPidAlive,
  mainHangCaptureLockPath,
  passMainHangCapture,
  releaseMainHangCapture
} from '../../main/hang-watchdog/main-hang-capture-lock'
import { sendRequest } from './transport'
import { RuntimeClientError } from './types'

// Why: a hung runtime fails every CLI call; one record per window is enough, and an older one
// (a CLI snapshot never gets a closing line) says nothing about this timeout.
const RECORD_FRESH_MS = 120_000
const CAPTURE_ENTRY = 'main-hang-capture-entry.js'
const STATUS_CHECK_TIMEOUT_MS = 3_000

export type MainHangCaptureOptions = {
  reportPath: string
  parentPid: number
  unresponsiveMs: number
  detectedAt: number
  observer: string
}

export type MainHangRecordDeps = {
  /** True when the runtime answers a short status check. */
  probe: () => Promise<boolean>
  /** Returns the pid of the process that captures, when it is another one. */
  startCapture: (options: MainHangCaptureOptions) => number | undefined
  isAlive: (pid: number) => boolean
  now: () => number
}

type HangRecord = { path: string; open: boolean; mtimeMs: number }

function findNewestMainHangRecord(userDataPath: string, pid: number): HangRecord | null {
  const dir = join(userDataPath, MAIN_HANG_RECORD_DIR)
  try {
    const names = readdirSync(dir)
      .filter((name) => name.startsWith(mainHangRecordPrefix(pid)) && name.endsWith('.txt'))
      .sort((a, b) => b.localeCompare(a))
    for (const name of names) {
      const path = join(dir, name)
      const text = readFileSync(path, 'utf8')
      // Why: a capture that lost the lock writes a stub that reads nothing; the record it defers to is older.
      if (text.includes(MAIN_HANG_RECORD_DEFERRED_LINE)) {
        continue
      }
      return {
        path,
        open: !text.includes(MAIN_HANG_RECORD_RESOLVED_LINE),
        mtimeMs: statSync(path).mtimeMs
      }
    }
    return null
  } catch {
    return null
  }
}

// Why: any reply, even an error, shows the main thread still serves requests.
export async function answersStatusCheck(metadata: RuntimeMetadata): Promise<boolean> {
  try {
    await sendRequest(metadata, 'status.get', undefined, STATUS_CHECK_TIMEOUT_MS)
    return true
  } catch {
    return false
  }
}

// Why detached: sample on an Electron process takes 4 to 20 s; the timed-out call returns now.
function startDetachedCapture(options: MainHangCaptureOptions): number | undefined {
  mkdirSync(dirname(options.reportPath), { recursive: true })
  // Why: the placeholder makes later timeouts see a fresh record instead of capturing again.
  writeFileSync(options.reportPath, `Recording Orca Lab main process ${options.parentPid}...\n`)
  const child = spawn(process.execPath, [join(__dirname, CAPTURE_ENTRY), JSON.stringify(options)], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })
  child.unref()
  return child.pid
}

export function parseMainHangCaptureOptions(
  raw: string | undefined
): MainHangCaptureOptions | null {
  try {
    const value = JSON.parse(raw ?? '') as Partial<MainHangCaptureOptions>
    return typeof value.reportPath === 'string' &&
      Number.isInteger(value.parentPid) &&
      (value.parentPid ?? 0) > 0 &&
      Number.isFinite(value.unresponsiveMs) &&
      Number.isFinite(value.detectedAt) &&
      typeof value.observer === 'string'
      ? (value as MainHangCaptureOptions)
      : null
  } catch {
    return null
  }
}

function withSentence(error: RuntimeClientError, sentence: string, path: string | null) {
  return new RuntimeClientError(error.code, `${error.message} ${sentence}`, {
    ...(error.data && typeof error.data === 'object' ? error.data : {}),
    mainHangRecordPath: path
  })
}

// Why: whoever hits the timeout should be able to attach the record without hunting for it.
export async function withMainHangRecord(
  error: unknown,
  request: {
    userDataPath: string
    pid: number
    method: string
    timeoutMs: number
    /** False for a stream's idle timeout, which does not show that a request went unanswered. */
    mayCapture: boolean
  },
  deps: Partial<MainHangRecordDeps> & Pick<MainHangRecordDeps, 'probe'>
): Promise<unknown> {
  if (!(error instanceof RuntimeClientError) || error.code !== 'runtime_timeout') {
    return error
  }
  const { userDataPath, pid, method } = request
  const now = (deps.now ?? Date.now)()
  const newest = findNewestMainHangRecord(userDataPath, pid)
  if (newest && now - newest.mtimeMs < RECORD_FRESH_MS) {
    return newest.open
      ? withSentence(
          error,
          `Orca Lab recorded where its main process ${pid} waits in ${newest.path}; attach it when you report this.`,
          newest.path
        )
      : withSentence(
          error,
          `The newest hang record for Orca Lab process ${pid}, ${newest.path}, ends with the main thread answering again.`,
          newest.path
        )
  }
  // Why: a short probe (agent hooks wait 1 s) timing out does not show a hang; never probe or sample for it.
  if (!request.mayCapture || request.timeoutMs < MAIN_HANG_RECORD_TIMEOUT_MS) {
    return error
  }
  if (await deps.probe()) {
    return withSentence(
      error,
      `The runtime answered a status check right after, so its main thread is not stuck; the ${method} request itself did not finish.`,
      null
    )
  }
  const isAlive = deps.isAlive ?? isPidAlive
  if (!isAlive(pid)) {
    return withSentence(error, `Orca Lab process ${pid} is no longer running.`, null)
  }
  const reportPath = mainHangRecordPath(userDataPath, pid, now)
  try {
    return startOneCapture(error, request, deps, { isAlive, now, reportPath })
  } catch {
    // Why: the timeout and its request id are what the caller acts on; recording is extra (ORCA-1820 M1).
    return withSentence(error, `The CLI could not start recording Orca Lab process ${pid}.`, null)
  }
}

function startOneCapture(
  error: RuntimeClientError,
  request: { pid: number; method: string; timeoutMs: number },
  deps: Partial<MainHangRecordDeps>,
  context: { isAlive: (pid: number) => boolean; now: number; reportPath: string }
): RuntimeClientError {
  const { pid, method } = request
  const { reportPath, now } = context
  const lockPath = mainHangCaptureLockPath(dirname(reportPath), pid)
  // Why: requests that time out together, in this process or another CLI, start one capture between them.
  const claim = claimMainHangCapture(
    lockPath,
    { ownerPid: process.pid, reportPath, startedAt: now },
    { isAlive: context.isAlive, now: deps.now ?? Date.now }
  )
  if (!claim.claimed) {
    return claim.holder
      ? withSentence(
          error,
          `Orca Lab is already recording where its main process ${pid} waits in ${claim.holder.reportPath}; attach it when you report this.`,
          claim.holder.reportPath
        )
      : withSentence(
          error,
          `Orca Lab is already recording where its main process ${pid} waits.`,
          null
        )
  }
  let capturePid: number | undefined
  try {
    capturePid = (deps.startCapture ?? startDetachedCapture)({
      reportPath,
      parentPid: pid,
      unresponsiveMs: request.timeoutMs,
      detectedAt: now,
      observer: `the CLI's ${method} request or a status check after it`
    })
  } catch (startError) {
    try {
      releaseMainHangCapture(lockPath, reportPath)
    } catch {
      // Why: a lock left here reads as left over once this CLI process exits.
    }
    throw startError
  }
  if (capturePid !== undefined) {
    try {
      passMainHangCapture(lockPath, reportPath, capturePid)
    } catch {
      // Why: the capture runs anyway; the lock just keeps naming this process until it exits.
    }
  }
  return withSentence(
    error,
    `The CLI is recording where Orca Lab's main process ${pid} waits in ${reportPath} (done within about 60 s); attach it when you report this.`,
    reportPath
  )
}
