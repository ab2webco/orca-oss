import { join } from 'node:path'

// Why 2 s: a suspended or fully blocked process moves neither counter, and a starved one moves both within it.
export const PROGRESS_INTERVAL_MS = 2_000
// Why: top needs about 2.5 s and sysctl or ps well under 1 s; short caps leave the record's budget to sample.
const TOP_TIMEOUT_MS = 10_000
const QUICK_COMMAND_TIMEOUT_MS = 5_000
// Why: USER_HZ is 100 on every Linux Orca supports; reading it would mean spawning getconf.
const LINUX_TICKS_PER_SECOND = 100
// Why: macOS keeps its swap files here, so this volume's free space is what swap can still grow into.
const MACOS_SWAP_VOLUME = '/System/Volumes/VM'

export type ProcessCounters = { cpuMs: number; contextSwitches: number }

export type ProgressReadings = {
  first: ProcessCounters
  second: ProcessCounters
  /** The gap between the two readings: top's -s interval on macOS, a clock reading on Linux. */
  elapsedMs: number
  gapSource: 'top interval' | 'clock'
}

export type MachineLoad = {
  loadAverage: number
  cpuCount: number
  /** Null where swap use cannot be read. */
  swapUsedMb: number | null
  swapTotalMb: number | null
}

// Why 'no-progress', not 'suspended': a process whose threads all block in a wait reads the same (ORCA-1820).
export type ProgressVerdict = 'no-progress' | 'starved' | 'running' | 'unknown'

export type MainProcessProgressDeps = {
  platform: NodeJS.Platform
  /** timeoutMs caps this one command; the record passes what is left of its budget. */
  run: (file: string, args: string[], timeoutMs?: number) => string
  readText: (path: string) => string
  listDir: (path: string) => string[]
  sleep: (ms: number) => void
  now: () => number
  loadAverage: () => number
  cpuCount: () => number
  freeDiskBytes: (path: string) => number
  /** The pid this code runs in; a process cannot judge its own progress. */
  selfPid: number
}

// Why: top prints mm:ss.cc, or hh:mm:ss once a process has used an hour of CPU.
function parseCpuTimeMs(text: string): number | null {
  const parts = text.split(':').map(Number)
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) {
    return null
  }
  return Math.round(parts.reduce((total, part) => total * 60 + part, 0) * 1000)
}

/** Reads the two samples of `top -l 2 -pid N -stats pid,time,csw`. */
export function parseDarwinTopCounters(output: string, pid: number): ProcessCounters[] {
  const counters: ProcessCounters[] = []
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\S+)\s+(\d+)\+?\s*$/.exec(line)
    if (match && Number(match[1]) === pid) {
      const cpuMs = parseCpuTimeMs(match[2])
      if (cpuMs !== null) {
        counters.push({ cpuMs, contextSwitches: Number(match[3]) })
      }
    }
  }
  return counters
}

function readLinuxCounters(pid: number, deps: MainProcessProgressDeps): ProcessCounters {
  // Why: utime and stime are fields 14 and 15, counted after the ')' that ends a comm with spaces.
  const stat = deps.readText(`/proc/${pid}/stat`)
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  const ticks = Number(fields[11]) + Number(fields[12])
  // Why: /proc/<pid>/status counts the leading thread only, so add up every thread.
  let contextSwitches = 0
  for (const tid of deps.listDir(`/proc/${pid}/task`)) {
    const status = deps.readText(join(`/proc/${pid}/task`, tid, 'status'))
    for (const match of status.matchAll(/^(?:non)?voluntary_ctxt_switches:\s*(\d+)/gm)) {
      contextSwitches += Number(match[1])
    }
  }
  if (!Number.isFinite(ticks)) {
    throw new Error(`unreadable /proc/${pid}/stat`)
  }
  return { cpuMs: (ticks * 1000) / LINUX_TICKS_PER_SECOND, contextSwitches }
}

export function readProgress(
  pid: number,
  deps: MainProcessProgressDeps
): ProgressReadings | string {
  try {
    if (deps.platform === 'darwin') {
      const output = deps.run(
        '/usr/bin/top',
        [
          '-l',
          '2',
          '-s',
          String(PROGRESS_INTERVAL_MS / 1000),
          '-pid',
          String(pid),
          '-stats',
          'pid,time,csw'
        ],
        TOP_TIMEOUT_MS
      )
      const counters = parseDarwinTopCounters(output, pid)
      if (counters.length !== 2) {
        return `top printed ${counters.length} readings of process ${pid}, not 2`
      }
      // Why: top's own start-up is not part of the gap, and its output has no finer clock than -s.
      return {
        first: counters[0],
        second: counters[1],
        elapsedMs: PROGRESS_INTERVAL_MS,
        gapSource: 'top interval'
      }
    }
    if (deps.platform === 'linux') {
      const first = readLinuxCounters(pid, deps)
      const firstAt = deps.now()
      deps.sleep(PROGRESS_INTERVAL_MS)
      const secondAt = deps.now()
      const second = readLinuxCounters(pid, deps)
      return { first, second, elapsedMs: secondAt - firstAt, gapSource: 'clock' }
    }
    return `no CPU time or context-switch reading on ${deps.platform}`
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function megabytes(text: string): number | null {
  const value = Number.parseFloat(text)
  return Number.isFinite(value) ? Math.round(value) : null
}

export function readMachineLoad(deps: MainProcessProgressDeps, readSwap = true): MachineLoad {
  const load: MachineLoad = {
    loadAverage: deps.loadAverage(),
    cpuCount: deps.cpuCount(),
    swapUsedMb: null,
    swapTotalMb: null
  }
  if (!readSwap) {
    return load
  }
  try {
    if (deps.platform === 'darwin') {
      // Prints "total = 18432.00M  used = 17600.00M  free = 832.00M  (encrypted)".
      const usage = deps.run('/usr/sbin/sysctl', ['-n', 'vm.swapusage'], QUICK_COMMAND_TIMEOUT_MS)
      load.swapTotalMb = megabytes(/total = ([\d.]+)M/.exec(usage)?.[1] ?? '')
      load.swapUsedMb = megabytes(/used = ([\d.]+)M/.exec(usage)?.[1] ?? '')
    } else if (deps.platform === 'linux') {
      const meminfo = deps.readText('/proc/meminfo')
      const kb = (name: string): number | null => {
        const value = new RegExp(`^${name}:\\s*(\\d+) kB`, 'm').exec(meminfo)?.[1]
        return value === undefined ? null : Number(value)
      }
      const total = kb('SwapTotal')
      const free = kb('SwapFree')
      load.swapTotalMb = total === null ? null : Math.round(total / 1024)
      load.swapUsedMb = total === null || free === null ? null : Math.round((total - free) / 1024)
    }
  } catch {
    // Why: swap is context for the verdict; without it the record still says what it read.
  }
  return load
}

const SELF_REASON =
  'this recorder runs inside the process it measures, so its own work would move the counters, and a suspended process could not run it at all; it reads nothing to judge by'

export function progressVerdict(
  pid: number,
  readings: ProgressReadings | string,
  load: MachineLoad,
  deps: Pick<MainProcessProgressDeps, 'selfPid'>
): { verdict: ProgressVerdict; reason: string } {
  if (pid === deps.selfPid) {
    return { verdict: 'unknown', reason: SELF_REASON }
  }
  if (typeof readings === 'string') {
    return { verdict: 'unknown', reason: `could not read its progress (${readings})` }
  }
  const cpuMoved = readings.second.cpuMs - readings.first.cpuMs
  const switchesMoved = readings.second.contextSwitches - readings.first.contextSwitches
  if (cpuMoved === 0 && switchesMoved === 0) {
    return {
      verdict: 'no-progress',
      reason: `its CPU time and context switches did not move at all in ${readings.elapsedMs} ms, so it is suspended or every thread is blocked; the process state below tells a signal stop apart`
    }
  }
  const moved = `its CPU time moved ${cpuMoved} ms and its context switches ${switchesMoved}`
  const loadText = `the 1-minute load average (${load.loadAverage.toFixed(2)})`
  // Why: these counters cover every thread, so they cannot tell a busy main thread from a waiting one.
  const limit = 'which cannot tell a busy main thread from one that waits'
  if (load.cpuCount > 0 && load.loadAverage >= load.cpuCount) {
    return {
      verdict: 'starved',
      reason: `${moved}, while ${loadText} was at least the CPU count (${load.cpuCount}), ${limit}`
    }
  }
  return {
    verdict: 'running',
    reason: `${moved}, and ${loadText} was below the CPU count (${load.cpuCount}), ${limit}`
  }
}

/** ps STAT on macOS, the state field of /proc/<pid>/stat on Linux; null where neither exists. */
export function readProcessState(pid: number, deps: MainProcessProgressDeps): string | null {
  try {
    if (deps.platform === 'darwin') {
      return (
        deps.run('/bin/ps', ['-o', 'stat=', '-p', String(pid)], QUICK_COMMAND_TIMEOUT_MS).trim() ||
        null
      )
    }
    if (deps.platform === 'linux') {
      const stat = deps.readText(`/proc/${pid}/stat`)
      return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0] || null
    }
  } catch {
    // Why: the state only separates causes; without it the verdict still stands on the counters.
  }
  return null
}

export function describeProcessState(
  state: string | null,
  platform: NodeJS.Platform,
  noProgress = false
): string {
  if (state === null) {
    return 'not read'
  }
  const first = state[0]
  if (first === 'T') {
    return `${state}: stopped by a signal; kill -CONT resumes it`
  }
  if (first === 'R') {
    return `${state}: runnable`
  }
  if (first === 'Z') {
    return `${state}: exited, not yet reaped by its parent`
  }
  if (platform === 'linux') {
    if (first === 't') {
      return `${state}: stopped by a tracer such as a debugger; kill -CONT does not resume it`
    }
    if (first === 'D') {
      return `${state}: in an uninterruptible wait, usually on disk or network I/O; kill -CONT does not help`
    }
    if (first === 'S') {
      return `${state}: sleeping in an interruptible wait, which blocked threads show`
    }
    return `${state}: not described here; see man 5 proc`
  }
  if (platform === 'darwin') {
    if (first === 'U') {
      return `${state}: in an uninterruptible wait, usually on disk or network I/O; kill -CONT does not help`
    }
    // Measured on macOS 27.2: blocked processes and one held by task_suspend all show S, and SIGCONT lifts that hold.
    if (first === 'S' || first === 'I') {
      const sleeping = `${state}: sleeping, which blocked threads show`
      return noProgress
        ? `${sleeping}; with no progress it can also be a pause, such as the one macOS puts on an app when swap runs out, and kill -CONT lifts that`
        : sleeping
    }
    return `${state}: not described here; see man ps`
  }
  return `${state}: not described here`
}

function macosFreeDiskText(deps: MainProcessProgressDeps): string {
  try {
    return `, ${Math.round(deps.freeDiskBytes(MACOS_SWAP_VOLUME) / 1024 / 1024)} MB of disk free for swap`
  } catch {
    return ', free disk space not read'
  }
}

/** The record's progress section: what was read, then one verdict that never goes past it. */
export function mainProcessProgressSection(pid: number, deps: MainProcessProgressDeps): string {
  // Why: the in-process watchdog cannot judge itself, so it spends no time on top, sysctl or ps (ORCA-1820 C3).
  const self = pid === deps.selfPid
  const readings = self ? 'not read: it measures its own process' : readProgress(pid, deps)
  const load = readMachineLoad(deps, !self)
  const { verdict, reason } = progressVerdict(pid, readings, load, deps)
  const lines = [`Verdict: ${verdict}: ${reason}.`]
  const state = self ? 'not read: it measures its own process' : null
  lines.push(
    `Process state: ${state ?? describeProcessState(readProcessState(pid, deps), deps.platform, verdict === 'no-progress')}`
  )
  if (typeof readings !== 'string') {
    const describe = (counters: ProcessCounters): string =>
      `CPU time ${counters.cpuMs} ms, ${counters.contextSwitches} context switches`
    const gap =
      readings.gapSource === 'top interval'
        ? `after top's ${readings.elapsedMs} ms interval`
        : `${readings.elapsedMs} ms later`
    lines.push(`First reading: ${describe(readings.first)}`)
    lines.push(`Second reading, ${gap}: ${describe(readings.second)}`)
  }
  const swap =
    load.swapUsedMb === null || load.swapTotalMb === null
      ? 'swap use not read'
      : `swap ${load.swapUsedMb} of ${load.swapTotalMb} MB in use`
  // Why: Node reports a load average of 0 on Windows, which would read as an idle machine.
  const loadText =
    deps.platform === 'win32'
      ? `load average not read on win32`
      : `load average ${load.loadAverage.toFixed(2)} over 1 minute`
  const disk = deps.platform === 'darwin' ? macosFreeDiskText(deps) : ''
  lines.push(`Machine: ${loadText} on ${load.cpuCount} CPUs, ${swap}${disk}`)
  return lines.join('\n')
}
