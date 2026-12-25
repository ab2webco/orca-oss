import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  claimMainHangCapture,
  mainHangCaptureLockPath
} from '../../main/hang-watchdog/main-hang-capture-lock'

const exitOf = (command: string, args: string[]): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore' })
    child.on('error', reject)
    child.on('close', resolve)
  })

// ORCA-1820 C1: the detached capture runs under the lock the CLI claimed for it, or it records nothing.
describe('main-hang-capture-entry', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'hang-entry-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('records the stalled process under the lock the CLI claimed, then frees it', async () => {
    const entry = join(dir, 'entry.cjs')
    await build({
      entryPoints: [join(process.cwd(), 'src/cli/runtime/main-hang-capture-entry.ts')],
      outfile: entry,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent'
    })
    // Why an exited child: every reading of it fails at once, so the test does not wait on sample.
    const target = spawn(process.execPath, ['-e', ''])
    const targetPid = target.pid as number
    await new Promise((resolve) => target.on('close', resolve))

    const logs = join(dir, 'logs')
    mkdirSync(logs)
    const reportPath = join(logs, `main-hang-${targetPid}-2026-12-23T21-22-32-000Z.txt`)
    const lockPath = mainHangCaptureLockPath(logs, targetPid)
    // As withMainHangRecord does: claim for this record, write the placeholder, then start the entry.
    expect(
      claimMainHangCapture(lockPath, { ownerPid: process.pid, reportPath, startedAt: Date.now() })
    ).toEqual({ claimed: true })
    writeFileSync(reportPath, `Recording Orca Lab main process ${targetPid}...\n`)
    const options = {
      reportPath,
      parentPid: targetPid,
      unresponsiveMs: 60_000,
      detectedAt: Date.now(),
      observer: "the CLI's status.get request or a status check after it"
    }

    expect(await exitOf(process.execPath, [entry, JSON.stringify(options)])).toBe(0)

    const text = readFileSync(reportPath, 'utf8')
    expect(text).not.toContain('Another capture of process')
    expect(text).toContain(`Orca Lab main process ${targetPid} stopped answering the CLI's`)
    expect(text).toContain('== Progress of the main process ==')
    expect(text).toContain('== Threads of the main process ==')
    expect(existsSync(lockPath)).toBe(false)
  }, 60_000)
})
