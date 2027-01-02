import type { MainProcessProgressDeps } from './main-process-progress'

// Why as long as the record's whole budget: this read is the last one, the caller cuts it to what is left,
// and macOS drops the line later, so giving up early loses it (3.25 s at load 20; the freezes were at 35 to 118).
export const LOW_SWAP_LOG_TIMEOUT_MS = 60_000
const WINDOW_MINUTES = 10
const MAX_LINES = 5
// The kernel's text: "memorystatus: suspending %s [%d] due to swap exhaustion", from proc_dopcontrol in
// XNU's bsd/kern/kern_proc.c (xnu-12377.121.6). The macOS 27.2 kernel binary has "memorystatus: " twice.
const PAUSE_START = 'memorystatus: suspending '
const pauseEnd = (pid: number): string => ` [${pid}] due to swap exhaustion`

/** Whether the kernel logged that it paused this process for low swap; never claims that it did not. */
export function macosLowSwapPauseSection(
  pid: number,
  deps: Pick<MainProcessProgressDeps, 'run' | 'selfPid'>
): string {
  if (pid === deps.selfPid) {
    return 'Not read: this recorder runs inside the process it measures, so a pause would have stopped it too.'
  }
  let output: string
  try {
    output = deps.run(
      '/usr/bin/log',
      [
        'show',
        '--last',
        `${WINDOW_MINUTES}m`,
        '--style',
        'syslog',
        '--predicate',
        `process == "kernel" AND eventMessage CONTAINS "${PAUSE_START}" AND eventMessage CONTAINS "${pauseEnd(pid)}"`
      ],
      LOW_SWAP_LOG_TIMEOUT_MS
    )
  } catch (error) {
    const [first, ...logSaid] = (error instanceof Error ? error.message : String(error))
      .trim()
      .split(/\s*\n\s*/)
    // Why: Node's first line echoes the command, whose predicate reads like a pause that was found.
    return `Not readable: ${logSaid.join(' | ') || first.replace(/^Command failed: .*/, 'log failed without saying why')}`
  }
  const lines = output.split(/\r?\n/)
  // Why: log prints its header even when nothing matches, so without it the read itself failed.
  if (!lines[0].startsWith('Timestamp')) {
    return 'Not readable: log printed no header, so it is unknown whether it read anything'
  }
  const found = lines.filter((line) => line.includes(PAUSE_START) && line.includes(pauseEnd(pid)))
  if (found.length === 0) {
    return `No line found in the last ${WINDOW_MINUTES} minutes of the kernel log. This does not show that it was not paused: macOS drops log lines, and the pause may be older.`
  }
  return [
    `Found: macOS paused process ${pid} because swap ran out, at the times below. If it is still paused, kill -CONT ${pid} lifts one pause; free memory or disk space first, or it can be paused again.`,
    ...found.slice(-MAX_LINES)
  ].join('\n')
}
