import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runElectronFixture } from './electron-fixture-display'
import { fixtureStepMarkerSource } from './electron-fixture-steps'

const needsXvfb = process.platform === 'linux'
const hasXvfb = !needsXvfb || spawnSync('which', ['Xvfb'], { stdio: 'ignore' }).status === 0

describe.skipIf(!hasXvfb)('runElectronFixture when the fixture outlives its timeout', () => {
  const roots: string[] = []
  afterEach(() => {
    roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }))
  })

  // Why (ORCA-761): a spawn timeout used to fail on `run.error` before the result file was read,
  // so the macOS reports never said which step Electron was waiting on.
  it('names the last step the fixture marked and when each step ran', async () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-fixture-steps-'))
    roots.push(root)
    const resultPath = join(root, 'result.json')
    const fixturePath = join(root, 'main.cjs')
    // Why node and not Electron: the launcher is under test; a stalled boot is any child that never exits.
    writeFileSync(
      fixturePath,
      `${fixtureStepMarkerSource(resultPath)}\nmark('waiting on a stalled boot')\nsetInterval(() => {}, 1000)\n`
    )

    const run = runElectronFixture(process.execPath, [fixturePath], process.env, resultPath, {
      timeoutMs: 8_000
    })

    await expect(run).rejects.toThrow(/ETIMEDOUT after \d+ ms/)
    await expect(run).rejects.toThrow('last step: waiting on a stalled boot\n')
    await expect(run).rejects.toThrow(
      /steps \(ms since Electron started\): starting \d+, waiting on a stalled boot \d+/
    )
  }, 90_000)
})
