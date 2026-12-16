// Ours: upstream runs the updater on @orca/process-host, a workspace package this repo does not carry.
// Same spec and result shape for the one caller (agent-cli-updater-process.ts), without the package.

import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { getSystem32ExePath } from '../windows/windows-command-paths'

export type UpdaterSpawnSpec = {
  program: string
  args: readonly string[]
  cwd: string
  env: Record<string, string>
}

export type UpdaterProcessSpec = UpdaterSpawnSpec & {
  timeoutMs: number
  maxOutputBytes: number
  /** Resolves only once the whole process tree is gone, so a deferred update can start safely. */
  terminationBarrier?: boolean
  signal?: AbortSignal
  /** Spawns the child here so its output and exit can be watched as they happen. */
  launch?: (spec: UpdaterSpawnSpec) => { child: ChildProcess; withdrawPendingLaunch: () => void }
}

export type UpdaterProcessResult = {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
}

const KILL_GRACE_MS = 3_000
const TREE_GONE_WAIT_MS = 5_000

/** A group leader on POSIX so one signal reaches everything the updater started. */
export function spawnProcess(spec: UpdaterSpawnSpec): ChildProcess {
  return spawn(spec.program, [...spec.args], {
    cwd: spec.cwd,
    env: spec.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true
  })
}

function tailCapture(maxBytes: number): {
  write: (chunk: Buffer | string) => void
  text: () => string
} {
  let kept = Buffer.alloc(0)
  return {
    write(chunk) {
      const next = Buffer.concat([kept, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])
      kept = next.length > maxBytes ? next.subarray(next.length - maxBytes) : next
    },
    text: () => kept.toString('utf8')
  }
}

function treeAlive(pid: number): boolean {
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function signalTree(pid: number, signal: 'SIGTERM' | 'SIGKILL'): void {
  if (process.platform === 'win32') {
    execFile(getSystem32ExePath('taskkill.exe'), ['/pid', String(pid), '/T', '/F'], () => {})
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    // Already gone.
  }
}

async function waitTreeGone(pid: number): Promise<void> {
  const deadline = Date.now() + TREE_GONE_WAIT_MS
  while (Date.now() < deadline && treeAlive(pid)) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** Nonzero exits resolve; spawn errors reject. Output keeps its tail, where the failure is. */
export function runProcess(
  spec: UpdaterProcessSpec,
  _outputCapture: 'tail' = 'tail'
): Promise<UpdaterProcessResult> {
  if (spec.signal?.aborted) {
    return Promise.resolve({ code: null, signal: null, stdout: '', stderr: '', timedOut: false })
  }
  return new Promise((resolve, reject) => {
    let child: ChildProcess
    try {
      child = spec.launch ? spec.launch(spec).child : spawnProcess(spec)
    } catch (error) {
      reject(error)
      return
    }
    const stdout = tailCapture(spec.maxOutputBytes)
    const stderr = tailCapture(spec.maxOutputBytes)
    child.stdout?.on('data', stdout.write)
    child.stderr?.on('data', stderr.write)
    let timedOut = false
    let settled = false
    let killTimer: ReturnType<typeof setTimeout> | undefined
    const pid = child.pid
    const stop = (): void => {
      if (pid === undefined || settled) {
        return
      }
      signalTree(pid, 'SIGTERM')
      killTimer = setTimeout(() => signalTree(pid, 'SIGKILL'), KILL_GRACE_MS)
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, spec.timeoutMs)
    const onAbort = (): void => stop()
    spec.signal?.addEventListener('abort', onAbort, { once: true })
    const settle = (act: () => void): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      clearTimeout(killTimer)
      spec.signal?.removeEventListener('abort', onAbort)
      act()
    }
    child.once('error', (error) => settle(() => reject(error)))
    child.once('close', (code, signal) => {
      const finish = (): void =>
        settle(() =>
          resolve({ code, signal, stdout: stdout.text(), stderr: stderr.text(), timedOut })
        )
      if (spec.terminationBarrier && pid !== undefined && (timedOut || spec.signal?.aborted)) {
        void waitTreeGone(pid).then(finish)
        return
      }
      finish()
    })
  })
}
