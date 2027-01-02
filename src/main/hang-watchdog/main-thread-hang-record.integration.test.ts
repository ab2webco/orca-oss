import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { writeMainThreadHangReport } from './main-thread-hang-report'

const CHILD_TOKEN = 'orca-hang-record-test-child'

// The host starts the real watchdog worker, then parks its main thread in spawnSync
// (0% CPU, like the 2026-11-19 hang) until the record holds a thread section.
const HOST_SCRIPT = `
const { Worker } = require('node:worker_threads')
const { spawnSync } = require('node:child_process')
const { join } = require('node:path')
const [entryPath, userDataPath, waiterPath, token] = process.argv.slice(2)
const worker = new Worker(entryPath, {
  workerData: {
    parentPid: process.pid,
    markerPath: join(userDataPath, 'main-thread-hang.json'),
    userDataPath,
    timeoutMs: 500,
    checkIntervalMs: 100
  }
})
const beat = setInterval(() => worker.postMessage({ type: 'heartbeat' }), 100)
setTimeout(() => {
  spawnSync(process.execPath, [waiterPath, userDataPath, token], { stdio: 'inherit', timeout: 60000 })
  setTimeout(() => {
    clearInterval(beat)
    worker.postMessage({ type: 'shutdown' })
    process.exit(0)
  }, 500)
}, 300)
`

const WAITER_SCRIPT = `
const { readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const dir = join(process.argv[2], 'logs')
const deadline = Date.now() + 55000
const captured = () => {
  try {
    return readdirSync(dir).some((name) =>
      name.endsWith('.txt') &&
      /== Threads of the main process ==\\r?\\n\\S/.test(readFileSync(join(dir, name), 'utf8'))
    )
  } catch {
    return false
  }
}
const timer = setInterval(() => {
  if (captured() || Date.now() > deadline) clearInterval(timer)
}, 100)
`

describe('main-thread hang record', () => {
  let root: string
  let entryPath: string

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'orca-hang-record-'))
    entryPath = join(root, 'main-thread-hang-watchdog-entry.cjs')
    await build({
      entryPoints: [
        join(process.cwd(), 'src/main/hang-watchdog/main-thread-hang-watchdog-entry.ts')
      ],
      outfile: entryPath,
      bundle: true,
      platform: 'node',
      target: 'node18',
      format: 'cjs',
      logLevel: 'silent'
    })
    writeFileSync(join(root, 'host.cjs'), HOST_SCRIPT)
    writeFileSync(join(root, 'waiter.cjs'), WAITER_SCRIPT)
  }, 30_000)

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('records where a blocked main thread waits and when it answers again', () => {
    const userDataPath = join(root, 'user-data')
    const host = spawnSync(
      process.execPath,
      [join(root, 'host.cjs'), entryPath, userDataPath, join(root, 'waiter.cjs'), CHILD_TOKEN],
      { encoding: 'utf8', timeout: 90_000 }
    )
    expect(host.status, host.stderr).toBe(0)

    const logsDir = join(userDataPath, 'logs')
    const records = readdirSync(logsDir).filter((name) => name.endsWith('.txt'))
    expect(records).toEqual([expect.stringMatching(new RegExp(`^main-hang-${host.pid}-`))])
    const text = readFileSync(join(logsDir, records[0]), 'utf8')
    expect(text).toContain(`Orca Lab main process ${host.pid} stopped answering`)
    // The child the main thread is parked on names the wait.
    expect(text).toContain(CHILD_TOKEN)
    if (process.platform === 'darwin') {
      // sample's main-thread stack reaches the spawnSync the thread is parked in.
      expect(text).toContain('com.apple.main-thread')
      expect(text).toContain('SyncProcessRunner')
    } else if (process.platform === 'linux') {
      expect(text).toMatch(new RegExp(`^${host.pid} \\S+ state=S `, 'm'))
    }
    // The watchdog runs inside the process it measures, so it never claims a verdict.
    expect(text).toContain('Verdict: unknown: this recorder runs inside the process it measures')
    expect(readdirSync(logsDir).filter((name) => name.endsWith('.lock'))).toEqual([])
    expect(text).toMatch(/Main thread answered again after \d+ ms\.\n$/)
    const marker = JSON.parse(readFileSync(join(userDataPath, 'main-thread-hang.json'), 'utf8'))
    expect(marker).toMatchObject({
      parentPid: host.pid,
      selfRecovered: true,
      reportPath: join(logsDir, records[0])
    })
  }, 120_000)
})

// ORCA-1820: no progress (16:22, kill -CONT revived it) must read apart from a process that runs.
describe('main-thread hang record verdict on a real process', () => {
  let root: string
  let target: ChildProcess | null = null
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-hang-verdict-'))
  })
  afterAll(() => {
    target?.kill('SIGKILL')
    rmSync(root, { recursive: true, force: true })
  })

  const progressOf = (
    pid: number,
    name: string
  ): { verdict: string; state: string; pause: string; machine: string } => {
    const reportPath = join(root, 'logs', `main-hang-${pid}-${name}.txt`)
    writeMainThreadHangReport({
      reportPath,
      parentPid: pid,
      unresponsiveMs: 30_000,
      detectedAt: Date.now()
    })
    const text = readFileSync(reportPath, 'utf8')
    return {
      verdict: /^Verdict: ([\w-]+)/m.exec(text)?.[1] ?? 'missing',
      state: /^Process state: (.*)$/m.exec(text)?.[1] ?? 'missing',
      pause: /^== macOS pause for low swap ==\n(.*)$/m.exec(text)?.[1] ?? 'missing',
      machine: /^Machine: (.*)$/m.exec(text)?.[1] ?? 'missing'
    }
  }

  it('on macOS and Linux reads no progress for a stopped or fully blocked process, and not for one that runs', async () => {
    // Why: disposable children; the test stops one itself, the recorder only reads.
    target = spawn(process.execPath, [
      '-e',
      'setInterval(() => { for (let i = 0; i < 2e5; i++); }, 5)'
    ])
    const blocked = spawn(process.execPath, [
      '-e',
      'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)'
    ])
    try {
      await new Promise((resolve) => setTimeout(resolve, 800))
      const pid = target.pid as number
      // Why: Windows CI never runs this file (verify-windows runs only win32-only files), so its
      // verdict is checked by the platform 'win32' unit test; this branch only keeps a local run honest.
      if (process.platform === 'win32') {
        expect(progressOf(pid, 'running').verdict).toBe('unknown')
        return
      }
      expect(progressOf(pid, 'running').verdict).toMatch(/^(running|starved)$/)
      // A process whose only thread blocks reads exactly like a stopped one; the state tells them apart.
      const waiting = progressOf(blocked.pid as number, 'blocked')
      expect(waiting.verdict).toBe('no-progress')
      expect(waiting.state).toMatch(/^S/)
      if (process.platform === 'darwin') {
        // Why by group 80 (admin): log show needs it, and a broken query must not pass as not readable.
        // No macOS CI job runs this file, so this holds on any admin's Mac rather than only under CI.
        const isAdmin = process.getgroups?.().includes(80) ?? false
        expect(waiting.pause).toMatch(isAdmin ? /^No line found in/ : /^Not readable: /)
        expect(waiting.machine).toMatch(/\d+ MB of disk free for swap$/)
      } else {
        expect(waiting.pause).toBe('missing')
      }
      target.kill('SIGSTOP')
      await new Promise((resolve) => setTimeout(resolve, 300))
      const stopped = progressOf(pid, 'stopped')
      expect(stopped.verdict).toBe('no-progress')
      expect(stopped.state).toMatch(/^T.*stopped by a signal/)
    } finally {
      // Why: Node throws ENOSYS for SIGCONT on Windows, where nothing was stopped.
      if (process.platform !== 'win32') {
        target.kill('SIGCONT')
      }
      blocked.kill('SIGKILL')
    }
  }, 120_000)
})
