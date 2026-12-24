import { join } from 'node:path'

// Why 2 s: a suspended or fully blocked process moves neither counter, and a starved one moves both within it.
export const PROGRESS_INTERVAL_MS = 2_000
// Why: USER_HZ is 100 on every Linux Orca supports; reading it would mean spawning getconf.
const LINUX_TICKS_PER_SECOND = 100

export type ProcessCounters = { cpuMs: number; contextSwitches: number }

export type ProgressReadings = {
  first: ProcessCounters
  second: ProcessCounters
  elapsedMs: number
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
  run: (file: string, args: string[]) => string
  readText: (path: string) => string
  listDir: (path: string) => string[]
  sleep: (ms: number) => void
  now: () => number
  loadAverage: () => number
  cpuCount: () => number
  /** The pid this code runs in; a process cannot see itself suspended. */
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
      const startedAt = deps.now()
      const output = deps.run('/usr/bin/top', [
        '-l',
        '2',
        '-s',
        String(PROGRESS_INTERVAL_MS / 1000),
        '-pid',
        String(pid),
        '-stats',
        'pid,time,csw'
      ])
      const counters = parseDarwinTopCounters(output, pid)
      if (counters.length !== 2) {
        return `top printed ${counters.length} readings of process ${pid}, not 2`
      }
      return { first: counters[0], second: counters[1], elapsedMs: deps.now() - startedAt }
    }
    if (deps.platform === 'linux') {
      const startedAt = deps.now()
      const first = readLinuxCounters(pid, deps)
      deps.sleep(PROGRESS_INTERVAL_MS)
      const second = readLinuxCounters(pid, deps)
      return { first, second, elapsedMs: deps.now() - startedAt }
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

export function readMachineLoad(deps: MainProcessProgressDeps): MachineLoad {
  const load: MachineLoad = {
    loadAverage: deps.loadAverage(),
    cpuCount: deps.cpuCount(),
    swapUsedMb: null,
    swapTotalMb: null
  }
  try {
    if (deps.platform === 'darwin') {
      // Prints "total = 18432.00M  used = 17600.00M  free = 832.00M  (encrypted)".
      const usage = deps.run('/usr/sbin/sysctl', ['-n', 'vm.swapusage'])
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

export function progressVerdict(
  pid: number,
  readings: ProgressReadings | string,
  load: MachineLoad,
  deps: Pick<MainProcessProgressDeps, 'selfPid'>
): { verdict: ProgressVerdict; reason: string } {
  if (typeof readings === 'string') {
    return { verdict: 'unknown', reason: `could not read its progress (${readings})` }
  }
  if (pid === deps.selfPid) {
    return {
      verdict: 'unknown',
      reason:
        'this recorder runs inside the process it measures, so its own work moves the counters, and a suspended process could not run it at all'
    }
  }
  const cpuMoved = readings.second.cpuMs - readings.first.cpuMs
  const switchesMoved = readings.second.contextSwitches - readings.first.contextSwitches
  if (cpuMoved === 0 && switchesMoved === 0) {
    return {
      verdict: 'no-progress',
      reason: `its CPU time and context switches did not move at all in ${readings.elapsedMs} ms, so it is suspended or every thread is blocked; the process state below tells a signal stop apart`
    }
  }
  // Why: more runnable threads than CPUs means every thread, this one's included, waits its turn.
  if (load.cpuCount > 0 && load.loadAverage >= load.cpuCount) {
    return {
      verdict: 'starved',
      reason: `it still moves, while the machine has more runnable work than CPUs`
    }
  }
  return {
    verdict: 'running',
    reason:
      'it still moves and the machine has CPUs to spare, so its main thread waits on something'
  }
}

/** ps STAT on macOS, the state field of /proc/<pid>/stat on Linux; null where neither exists. */
export function readProcessState(pid: number, deps: MainProcessProgressDeps): string | null {
  try {
    if (deps.platform === 'darwin') {
      return deps.run('/bin/ps', ['-o', 'stat=', '-p', String(pid)]).trim() || null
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

export function describeProcessState(state: string | null, platform: NodeJS.Platform): string {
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
  // Measured 2026-12-24 on macOS 27.2: processes blocked in sleep, a fifo read and Atomics.wait all show S.
  return platform === 'darwin'
    ? `${state}: sleeping, which blocked threads show; whether a Mach task suspension shows the same is not measured`
    : `${state}: sleeping or waiting, which blocked threads show`
}

/** The record's progress section: what was read, then one verdict that never goes past it. */
export function mainProcessProgressSection(pid: number, deps: MainProcessProgressDeps): string {
  const readings = readProgress(pid, deps)
  const load = readMachineLoad(deps)
  const { verdict, reason } = progressVerdict(pid, readings, load, deps)
  const lines = [`Verdict: ${verdict}: ${reason}.`]
  lines.push(`Process state: ${describeProcessState(readProcessState(pid, deps), deps.platform)}`)
  if (typeof readings !== 'string') {
    const describe = (counters: ProcessCounters): string =>
      `CPU time ${counters.cpuMs} ms, ${counters.contextSwitches} context switches`
    lines.push(`First reading: ${describe(readings.first)}`)
    lines.push(`Second reading, ${readings.elapsedMs} ms later: ${describe(readings.second)}`)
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
  lines.push(`Machine: ${loadText} on ${load.cpuCount} CPUs, ${swap}`)
  return lines.join('\n')
}
