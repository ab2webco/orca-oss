import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as RelayInstallMarkerModule from './ssh-relay-install-marker'
import type * as FsModule from 'node:fs'

vi.mock('electron', () => ({
  app: { getAppPath: () => '/mock/app' }
}))

// Why partial: the shell fixture below needs the real fs; only the local relay package lookups are faked.
vi.mock('fs', async (importOriginal) => ({
  ...(await importOriginal<typeof FsModule>()),
  existsSync: vi.fn().mockReturnValue(true),
  readFileSync: vi.fn().mockReturnValue('0.1.0+testhash')
}))

vi.mock('./relay-protocol', () => ({
  RELAY_VERSION: '0.1.0',
  RELAY_REMOTE_DIR: '.orca-remote',
  parseUnameToRelayPlatform: vi.fn().mockReturnValue('linux-x64'),
  RELAY_SENTINEL: 'ORCA-RELAY v0.1.0 READY\n',
  RELAY_SENTINEL_TIMEOUT_MS: 10_000
}))

vi.mock('./ssh-relay-deploy-helpers', () => ({
  uploadDirectory: vi.fn().mockResolvedValue(undefined),
  waitForSentinel: vi.fn().mockResolvedValue({ write: vi.fn(), onData: vi.fn(), onClose: vi.fn() }),
  isUnconfirmedSshCommandTermination: () => false,
  execCommand: vi.fn()
}))

vi.mock('./ssh-remote-node-resolution', () => ({
  resolveRemoteNodePath: vi.fn()
}))

vi.mock('./ssh-relay-install-marker', async (importOriginal) => ({
  ...(await importOriginal<typeof RelayInstallMarkerModule>()),
  createRelayInstallMarkerFileName: () => '.sftp-namespace-00000000000000000000000000000000'
}))

// isRelayAlreadyInstalled false: the dir lost relay-watcher.js, so the full deploy path runs.
vi.mock('./ssh-relay-versioned-install', () => ({
  readLocalFullVersion: vi.fn().mockReturnValue('0.1.0+testhash'),
  computeRemoteRelayDir: (home: string, v: string) => `${home}/.orca-remote/relay-${v}`,
  isRelayAlreadyInstalled: vi.fn().mockResolvedValue(false),
  finalizeInstall: vi.fn().mockResolvedValue(undefined),
  abandonInstall: vi.fn().mockResolvedValue(undefined),
  gcOldRelayVersions: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('./ssh-relay-install-lock', () => ({
  acquireInstallLock: vi.fn().mockResolvedValue(undefined),
  RELAY_INSTALL_LOCK_NAME: '.install-lock'
}))

import { deployAndLaunchRelay } from './ssh-relay-deploy'
import { execCommand } from './ssh-relay-deploy-helpers'
import { resolveRemoteNodePath } from './ssh-remote-node-resolution'
import {
  makeMockConnection,
  makeStagedFirstInstallExecPrefix,
  type SftpWriteCapture
} from './ssh-relay-native-deps-install-fixture'

const FAKE_HOME = '/home/u'
const RELAY_DIR_SUFFIX = '.orca-remote/relay-0.1.0+testhash'

// A remote host made of a temp dir: its relay dir, a node on PATH, and an npm that only records
// that it ran, so the real install command runs in a real shell with no registry.
let root = ''

// Why readdirSync: existsSync and readFileSync are mocked above to report the local relay package.
function npmInstallRan(): boolean {
  return readdirSync(root).includes('npm-install')
}

function writePackage(dir: string, version: string, files: Record<string, string>): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version, main: 'index.js' }))
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    writeFileSync(path.join(dir, name), body)
  }
}

function deployNativeDeps(versions: { nodePty: string; watcher: string }): void {
  const modules = path.join(root, 'home', RELAY_DIR_SUFFIX, 'node_modules')
  writePackage(path.join(modules, 'node-pty'), versions.nodePty, {
    'index.js': 'module.exports = {}',
    'lib/utils.js': 'exports.loadNativeModule = () => ({})'
  })
  writePackage(path.join(modules, '@parcel', 'watcher'), versions.watcher, {
    'index.js': 'module.exports = {}'
  })
}

function runOnFakeHost(command: string): string {
  const mapped = command.replaceAll(`${FAKE_HOME}/`, `${path.join(root, 'home')}/`)
  return execFileSync('sh', ['-c', mapped], { encoding: 'utf8' })
}

// Commands of the native-deps stage (install, rebuild, spawn-helper chmod, health probe and its
// stderr file) run for real on the fake host; the rest of the deploy is answered in order.
const NATIVE_DEPS_STAGE = ['npm install', 'npm rebuild', 'spawn-helper', '.npty-probe.stderr']

function queueDeploy(): void {
  // Clean stage root, launch socket probe, credential, readiness.
  const queue = [...(makeStagedFirstInstallExecPrefix() as string[]), '', 'DEAD', '', 'READY']
  vi.mocked(execCommand).mockImplementation(async (_conn, command) =>
    NATIVE_DEPS_STAGE.some((marker) => command.includes(marker))
      ? runOnFakeHost(command)
      : (queue.shift() ?? '')
  )
}

describe.skipIf(process.platform === 'win32')('relay deploy reuses deployed native deps', () => {
  const capture: SftpWriteCapture = { paths: [], contents: {}, execCallCountAtWrite: {} }

  beforeEach(() => {
    vi.clearAllMocks()
    root = mkdtempSync(path.join(os.tmpdir(), 'orca-relay-reuse-'))
    mkdirSync(path.join(root, 'home', RELAY_DIR_SUFFIX), { recursive: true })
    const bin = path.join(root, 'bin')
    mkdirSync(bin)
    symlinkSync(process.execPath, path.join(bin, 'node'))
    writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\ntouch '${root}/npm-'"$1"\n`, {
      mode: 0o755
    })
    vi.mocked(resolveRemoteNodePath).mockResolvedValue(path.join(bin, 'node'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('runs no npm install when the redeployed dir already holds the pinned deps', async () => {
    deployNativeDeps({ nodePty: '1.1.0', watcher: '2.5.6' })
    queueDeploy()

    await deployAndLaunchRelay(makeMockConnection(capture))

    expect(npmInstallRan(), 'npm must not run for deps that already load').toBe(false)
  })

  it('installs when a deployed dep is at another version', async () => {
    deployNativeDeps({ nodePty: '1.0.0', watcher: '2.5.6' })
    queueDeploy()

    await deployAndLaunchRelay(makeMockConnection(capture))

    expect(npmInstallRan(), 'a version mismatch must reinstall').toBe(true)
  })

  it('installs into a fresh dir with no node_modules', async () => {
    queueDeploy()

    await deployAndLaunchRelay(makeMockConnection(capture))

    expect(npmInstallRan(), 'a fresh dir must install').toBe(true)
  })
})
