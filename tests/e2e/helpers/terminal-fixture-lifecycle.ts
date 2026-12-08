import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/** Node fixture for a terminal pane: appends each stdin line to argv[2] and records its own lifecycle in argv[2].life. */
export function terminalSinkFixtureSource(): string {
  return [
    "import { appendFileSync } from 'node:fs'",
    'const sink = process.argv[2]',
    'const life = `${sink}.life`',
    'const record = (event, detail = {}) => {',
    '  try {',
    '    appendFileSync(life, `${JSON.stringify({ atMs: Date.now(), pid: process.pid, event, ...detail })}\\n`)',
    '  } catch {}',
    '}',
    "record('start', { ppid: process.ppid })",
    // Why: re-raise after recording so the fixture still dies the way an unobserved one would.
    "for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM', 'SIGQUIT']) {",
    '  const onSignal = () => {',
    "    record('signal', { signal })",
    '    process.removeListener(signal, onSignal)',
    '    process.kill(process.pid, signal)',
    '  }',
    '  process.on(signal, onSignal)',
    '}',
    "process.on('uncaughtExceptionMonitor', (error) => record('uncaught', { message: String(error?.stack ?? error) }))",
    "process.on('exit', (code) => record('exit', { code }))",
    "process.stdin.on('end', () => record('stdin-end'))",
    "process.stdin.on('error', (error) => record('stdin-error', { message: String(error) }))",
    "process.stdout.write('READY\\r\\n')",
    "process.stdin.setEncoding('utf8')",
    "let pending = ''",
    "process.stdin.on('data', (data) => {",
    "  record('stdin-data', { data })",
    '  pending += data',
    '  const lines = pending.split(/\\r\\n|\\r|\\n/)',
    "  pending = lines.pop() ?? ''",
    '  for (const line of lines) {',
    '    appendFileSync(sink, `${line}\\n`)',
    '    process.stdout.write(`LIVE:${line}\\r\\n`)',
    '  }',
    '})',
    'process.stdin.resume()'
  ].join('\n')
}

type LifecycleEvent = { atMs?: number; event?: string; pid?: number } & Record<string, unknown>

export function readTerminalFixtureLifecycle(sinkPath: string): LifecycleEvent[] {
  try {
    return readFileSync(`${sinkPath}.life`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as LifecycleEvent]
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // Why: EPERM means the pid exists; only ESRCH proves the fixture is gone.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function describePid(pid: number): string {
  if (process.platform === 'win32') {
    return `pid ${pid} alive=${isPidAlive(pid)}`
  }
  try {
    return execFileSync('ps', ['-o', 'pid=,ppid=,pgid=,tpgid=,stat=,tty=', '-p', String(pid)], {
      encoding: 'utf8'
    }).trim()
  } catch {
    return `pid ${pid} not running`
  }
}

/** Renders the fixture's recorded lifecycle and its process state, for failure evidence. */
export function describeTerminalFixture(sinkPath: string): string {
  const events = readTerminalFixtureLifecycle(sinkPath)
  const pid = events.findLast((event) => event.event === 'start')?.pid
  const lines = events.map((event) => JSON.stringify(event))
  lines.push(typeof pid === 'number' ? `ps: ${describePid(pid)}` : 'no start event recorded')
  return lines.join('\n')
}

export type TerminalFixtureState =
  | { kind: 'not-started' }
  | { kind: 'running'; pid: number }
  | { kind: 'ended'; pid: number; how: string }

export function readTerminalFixtureState(sinkPath: string): TerminalFixtureState {
  const events = readTerminalFixtureLifecycle(sinkPath)
  const pid = events.findLast((event) => event.event === 'start')?.pid
  if (typeof pid !== 'number') {
    return { kind: 'not-started' }
  }
  const end = events.find(
    (event) => event.pid === pid && (event.event === 'exit' || event.event === 'signal')
  )
  if (end) {
    const how =
      end.event === 'signal' ? `signal ${String(end.signal)}` : `exit code ${String(end.code)}`
    return { kind: 'ended', pid, how: `${how} at ${new Date(end.atMs ?? 0).toISOString()}` }
  }
  return isPidAlive(pid)
    ? { kind: 'running', pid }
    : { kind: 'ended', pid, how: 'pid gone with no exit or signal recorded' }
}

/** Throws only when the fixture has already ended: such a run cannot pass, and this names why instead of a lost key. */
export function expectTerminalFixtureRunning(sinkPath: string, label: string): void {
  // Why: a fixture created a moment ago may not have started yet; only a recorded or observed end counts.
  const state = readTerminalFixtureState(sinkPath)
  if (state.kind === 'ended') {
    throw new Error(
      `H1: the ${label} fixture (pid ${state.pid}) exited before the typed key (${state.how}):\n${describeTerminalFixture(sinkPath)}`
    )
  }
}
