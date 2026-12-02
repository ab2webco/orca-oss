import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RELAY_NATIVE_DEPS } from '../../../src/main/ssh/ssh-relay-native-dep-versions'

const SCRIPT = path.join(
  process.cwd(),
  'tests',
  'e2e',
  'fixtures',
  'docker-ssh-relay',
  'warm-relay-native-deps.sh'
)

// Fake npm: records its arguments, then either exits or stalls the way a hung registry download does.
const FAKE_NPM = `#!/bin/sh
echo "$*" > "$FAKE_STATE/npm-args"
if [ "$FAKE_NPM_MODE" = stall ]; then exec sleep 600; fi
exit 0
`

const roots: string[] = []

function readIfPresent(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
}

function runWarm(mode: 'ok' | 'stall'): {
  status: number | null
  npmArgs: string
  npmrc: string
  elapsedMs: number
} {
  const root = mkdtempSync(path.join(os.tmpdir(), 'orca-ssh-relay-warm-'))
  roots.push(root)
  const bin = path.join(root, 'bin')
  const home = path.join(root, 'home')
  for (const dir of [bin, home]) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(path.join(bin, 'npm'), FAKE_NPM)
  chmodSync(path.join(bin, 'npm'), 0o755)
  // Why a file and not a pipe: a stalled fake left behind must not hold spawnSync open.
  const outputFd = openSync(path.join(root, 'output.txt'), 'w')
  const started = Date.now()
  const result = spawnSync('sh', [SCRIPT], {
    env: {
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
      HOME: home,
      WARM_STEP_SECONDS: '1',
      FAKE_STATE: root,
      FAKE_NPM_MODE: mode
    },
    stdio: ['ignore', outputFd, outputFd],
    timeout: 15_000
  })
  const elapsedMs = Date.now() - started
  closeSync(outputFd)
  return {
    status: result.status,
    npmArgs: readIfPresent(path.join(root, 'npm-args')),
    npmrc: readIfPresent(path.join(home, '.npmrc')),
    elapsedMs
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe.skipIf(process.platform === 'win32')('docker-ssh-relay warm-relay-native-deps.sh', () => {
  it('caches exactly the native deps the relay installs, with its flags', () => {
    const run = runWarm('ok')

    const specs = Object.entries(RELAY_NATIVE_DEPS).map(([dep, version]) => `${dep}@${version}`)
    expect(run.status).toBe(0)
    expect(run.npmArgs).toBe(
      `install --ignore-scripts=false --omit=dev --no-audit --no-fund ${specs.join(' ')}`
    )
    expect(run.npmrc.split('\n')).toContain('prefer-offline=true')
  })

  it('cuts a stalled registry at the step cap and still finishes the image step', () => {
    const run = runWarm('stall')

    expect(run.status).toBe(0)
    expect(run.npmArgs).not.toBe('')
    expect(run.elapsedMs).toBeLessThan(10_000)
    expect(run.npmrc.split('\n')).toContain('prefer-offline=true')
  })
})
