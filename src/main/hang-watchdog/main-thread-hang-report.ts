import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  statfsSync,
  writeFileSync
} from 'node:fs'
import { availableParallelism, loadavg } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  MAIN_HANG_RECORD_DEFERRED_LINE,
  MAIN_HANG_RECORD_RESOLVED_LINE
} from '../../shared/main-hang-record'
import { redactString } from '../observability/redactor'
import {
  claimMainHangCapture,
  isPidAlive,
  mainHangCaptureLockPath,
  pruneLeftOverMainHangCaptureLocks,
  releaseMainHangCapture
} from './main-hang-capture-lock'
import { macosLowSwapPauseSection } from './macos-low-swap-pause'
import { mainProcessProgressSection, type MainProcessProgressDeps } from './main-process-progress'

const MAX_RECORDS = 5
const MAX_PROCESS_ROWS = 200
const MAX_COMMAND_CHARS = 500
const SAMPLE_SECONDS = '3'
const CAPTURE_TIMEOUT_MS = 30_000
// Why: ps -A takes well under 1 s; with top's 10 s and 5 s each for sysctl and ps -o stat=, sample keeps its full 30 s of the budget and log at least 5 s after it.
const PROCESS_LIST_TIMEOUT_MS = 5_000
// Why: every command of one record shares it, so the record ends before its lock reads as left over.
export const MAIN_HANG_RECORD_BUDGET_MS = 60_000
const PS_ARGS = ['-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'etime=', '-o', 'stat=', '-o', 'args=']
const WINDOWS_PROCESS_LIST =
  'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.CommandLine)" }'

export type HangReportDeps = MainProcessProgressDeps & {
  isAlive: (pid: number) => boolean
}

// Why: Atomics.wait is the one synchronous sleep that spawns nothing, so it cannot wake the main thread.
const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

const defaultDeps: HangReportDeps = {
  platform: process.platform,
  run: (file, args, timeoutMs) =>
    execFileSync(file, args, {
      encoding: 'utf8',
      timeout: timeoutMs ?? CAPTURE_TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
      // Why: sample prints progress on stderr, which would otherwise land in Orca's own log.
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    }),
  readText: (path) => readFileSync(path, 'utf8'),
  listDir: (path) => readdirSync(path),
  sleep: sleepSync,
  now: () => Date.now(),
  loadAverage: () => loadavg()[0],
  cpuCount: () => availableParallelism(),
  freeDiskBytes: (path) => {
    const { bavail, bsize } = statfsSync(path)
    return bavail * bsize
  },
  selfPid: process.pid,
  isAlive: isPidAlive
}

/** Caps each command at what is left of the record's budget, and skips it once none is left. */
function withinBudget(deps: HangReportDeps, deadline: number): HangReportDeps {
  return {
    ...deps,
    run: (file, args, timeoutMs = CAPTURE_TIMEOUT_MS) => {
      const left = deadline - deps.now()
      if (left <= 0) {
        throw new Error(
          `skipped: the record's ${MAIN_HANG_RECORD_BUDGET_MS / 1000} s budget ran out`
        )
      }
      return deps.run(file, args, Math.min(left, timeoutMs))
    }
  }
}

function describeError(error: unknown): string {
  return `(could not capture: ${error instanceof Error ? error.message : String(error)})`
}

// Why: a main thread parked in spawnSync/execSync leaves its child alive, which names the wait.
export function descendantProcessRows(listing: string, rootPid: number): string[] {
  const rows: { pid: number; ppid: number; line: string }[] = []
  for (const line of listing.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\d+)\s/.exec(line)
    if (match) {
      rows.push({ pid: Number(match[1]), ppid: Number(match[2]), line: line.trim() })
    }
  }
  const found = new Set([rootPid])
  let grew = true
  while (grew) {
    grew = false
    for (const row of rows) {
      if (!found.has(row.pid) && found.has(row.ppid)) {
        found.add(row.pid)
        grew = true
      }
    }
  }
  return rows
    .filter((row) => row.pid !== rootPid && found.has(row.pid))
    .filter((row) => !row.line.includes('pid= -o ppid=') && !row.line.includes('Win32_Process'))
    .slice(0, MAX_PROCESS_ROWS)
    .map((row) => redactString(row.line.slice(0, MAX_COMMAND_CHARS)))
}

function childProcessSection(pid: number, deps: HangReportDeps): string {
  try {
    const listing =
      deps.platform === 'win32'
        ? deps.run('powershell.exe', [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            WINDOWS_PROCESS_LIST
          ])
        : deps.run('ps', PS_ARGS, PROCESS_LIST_TIMEOUT_MS)
    const rows = descendantProcessRows(listing, pid)
    return rows.length > 0 ? rows.join('\n') : '(none)'
  } catch (error) {
    return describeError(error)
  }
}

function linuxThreadSection(pid: number, deps: HangReportDeps): string {
  const taskDir = `/proc/${pid}/task`
  const read = (path: string): string => {
    try {
      return deps.readText(path).trim()
    } catch {
      return '?'
    }
  }
  try {
    return deps
      .listDir(taskDir)
      .map((tid) => {
        const dir = join(taskDir, tid)
        // Why: comm may contain spaces or parens, so the state is the field after the last ')'.
        const stat = read(join(dir, 'stat'))
        const state = stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) || '?'
        const syscall = read(join(dir, 'syscall')).split(' ')[0]
        return `${tid} ${read(join(dir, 'comm'))} state=${state} wchan=${read(join(dir, 'wchan'))} syscall=${syscall}`
      })
      .join('\n')
  } catch (error) {
    return describeError(error)
  }
}

function nativeStackSection(pid: number, reportPath: string, deps: HangReportDeps): string {
  if (deps.platform === 'darwin') {
    const samplePath = `${reportPath}.sample`
    try {
      deps.run('/usr/bin/sample', [String(pid), SAMPLE_SECONDS, '-mayDie', '-file', samplePath])
      return deps.readText(samplePath)
    } catch (error) {
      return describeError(error)
    } finally {
      rmSync(samplePath, { force: true })
    }
  }
  return '(not captured on this platform; the child processes above are what it was running)'
}

function pruneOldRecords(reportPath: string, now: number, deps: HangReportDeps): void {
  const dir = dirname(reportPath)
  pruneLeftOverMainHangCaptureLocks(dir, deps)
  const names = readdirSync(dir)
  // Why: a force quit mid-sample leaves its scratch file; one older than a capture is orphaned.
  for (const name of names.filter((n) => n.startsWith('main-hang-') && n.endsWith('.sample'))) {
    const path = join(dir, name)
    if (now - statSync(path).mtimeMs > CAPTURE_TIMEOUT_MS) {
      rmSync(path, { force: true })
    }
  }
  const records = names
    .filter((name) => name.startsWith('main-hang-') && name.endsWith('.txt'))
    .map((name) => ({ path: join(dir, name), mtimeMs: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
  for (const record of records.slice(MAX_RECORDS)) {
    if (basename(record.path) !== basename(reportPath)) {
      rmSync(record.path, { force: true })
    }
  }
}

// Observation only: it reads the stalled process and never signals it. Besides the record it writes
// only the capture lock beside it, so requests that time out together run one capture.
export function writeMainThreadHangReport(
  options: {
    reportPath: string
    parentPid: number
    unresponsiveMs: number
    detectedAt: number
    /** What noticed the stall; the in-process watchdog by default. */
    observer?: string
    /** True in the CLI's detached capture, which runs under the lock the CLI claimed for this record. */
    adoptCaptureLock?: boolean
  },
  deps: HangReportDeps = defaultDeps
): void {
  const { reportPath, parentPid } = options
  mkdirSync(dirname(reportPath), { recursive: true })
  const header = [
    `Orca Lab main process ${parentPid} stopped answering ${options.observer ?? 'its main-thread heartbeat'}.`,
    `Detected at ${new Date(options.detectedAt).toISOString()}, after ${options.unresponsiveMs} ms without an answer.`,
    `Recorded by pid ${process.pid} on ${deps.platform} ${process.arch}, Node ${process.versions.node}, Electron ${process.versions.electron ?? 'none'}`,
    ''
  ]
  const lockPath = mainHangCaptureLockPath(dirname(reportPath), parentPid)
  const claim = claimMainHangCapture(
    lockPath,
    { ownerPid: process.pid, reportPath, startedAt: deps.now() },
    deps,
    options.adoptCaptureLock ?? false
  )
  if (!claim.claimed) {
    // Why: one capture per stall; several at once only slow the process they measure.
    const other = claim.holder ? ` and writes ${claim.holder.reportPath}` : ''
    writeFileSync(
      reportPath,
      `${header.join('\n')}\nAnother capture of process ${parentPid} is already running${other}; ${MAIN_HANG_RECORD_DEFERRED_LINE}.\n`
    )
    return
  }
  const budgeted = withinBudget(deps, deps.now() + MAIN_HANG_RECORD_BUDGET_MS)
  try {
    // Why: ps's exit SIGCHLD wakes a main thread parked in spawnSync, so read /proc before spawning it.
    const linuxThreads = deps.platform === 'linux' ? linuxThreadSection(parentPid, deps) : null
    // Why: write what is cheap first, so a capture that hangs or kills the worker still leaves a record.
    writeFileSync(reportPath, `${header.join('\n')}\n`)
    // Why before sample: the verdict reads the process as it was, not while sample reads it.
    appendFileSync(
      reportPath,
      `== Progress of the main process ==\n${mainProcessProgressSection(parentPid, budgeted)}\n\n`
    )
    appendFileSync(
      reportPath,
      [
        '== Child processes of the main process (pid ppid elapsed state command) ==',
        childProcessSection(parentPid, budgeted),
        '',
        '== Threads of the main process ==',
        ''
      ].join('\n')
    )
    appendFileSync(
      reportPath,
      `${linuxThreads ?? nativeStackSection(parentPid, reportPath, budgeted)}\n`
    )
    // Why last: a log read that is slow, denied or killed costs the record nothing written above it.
    if (deps.platform === 'darwin') {
      appendFileSync(
        reportPath,
        `\n== macOS pause for low swap ==\n${macosLowSwapPauseSection(parentPid, budgeted)}\n`
      )
    }
    try {
      pruneOldRecords(reportPath, Date.now(), deps)
    } catch {
      // Why: retention is housekeeping; failing it must not lose the record just written.
    }
  } finally {
    releaseMainHangCapture(lockPath, reportPath)
  }
}

export function appendMainThreadHangResolution(reportPath: string, unresponsiveMs: number): void {
  appendFileSync(reportPath, `\n${MAIN_HANG_RECORD_RESOLVED_LINE} ${unresponsiveMs} ms.\n`)
}
