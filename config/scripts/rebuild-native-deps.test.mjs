import { spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { writeFakeElectronRebuild } from './fake-electron-rebuild-fixture.mjs'
import { watchPathPresence } from './path-presence-watch-fixture.mjs'

const sourceScriptPath = fileURLToPath(new URL('./rebuild-native-deps.mjs', import.meta.url))
const sourceInstallScriptPath = fileURLToPath(
  new URL('./install-electron-package-binary.mjs', import.meta.url)
)
const sourceExtractorCommandPath = fileURLToPath(
  new URL('./electron-archive-extractor-command.mjs', import.meta.url)
)
const sourceStagedRebuildPath = fileURLToPath(
  new URL('./node-pty-staged-rebuild.mjs', import.meta.url)
)
const PID_RECORDER_FILE = 'pid-recorder.cjs'
const SPAWNED_PIDS_FILE = 'spawned-pids.log'

describe('rebuild-native-deps Electron install fallback', () => {
  it('continues non-strict postinstall when Electron retry download fails', () => {
    const projectDir = mkTempProject()

    try {
      writeFakeElectronPackage(projectDir)
      writeFakeElectronGet(projectDir, { downloadRejects: true })
      writeFakeExtractZip(projectDir, { createExecutable: false })
      writeFakeElectronRebuild(projectDir)

      const result = runRebuildScript(projectDir, {
        npm_lifecycle_event: 'postinstall',
        ORCA_STRICT_ELECTRON_INSTALL: ''
      })

      expect(result.status, result.stderr).toBe(0)
      expect(result.stderr).toContain('Electron install retry failed')
      expect(result.stderr).toContain(
        'Continuing postinstall because Electron binary installation failed'
      )
      expect(readFileSync(join(projectDir, 'electron-get.log'), 'utf8')).toBe(
        'download attempted\n'
      )
    } finally {
      removeTempProject(projectDir)
    }
  })

  it('fails strict postinstall when Electron retry download fails', () => {
    const projectDir = mkTempProject()

    try {
      writeFakeElectronPackage(projectDir)
      writeFakeElectronGet(projectDir, { downloadRejects: true })
      writeFakeExtractZip(projectDir, { createExecutable: false })
      writeFakeElectronRebuild(projectDir)

      const result = runRebuildScript(projectDir, {
        npm_lifecycle_event: 'postinstall',
        ORCA_STRICT_ELECTRON_INSTALL: '1'
      })

      expect(result.status).toBe(1)
      expect(result.stderr).toContain('Electron install retry failed')
      expect(result.stderr).not.toContain(
        'Continuing postinstall because Electron binary installation failed'
      )
    } finally {
      removeTempProject(projectDir)
    }
  })

  it('fails non-postinstall rebuild commands when Electron retry download fails', () => {
    const projectDir = mkTempProject()

    try {
      writeFakeElectronPackage(projectDir)
      writeFakeElectronGet(projectDir, { downloadRejects: true })
      writeFakeExtractZip(projectDir, { createExecutable: false })
      writeFakeElectronRebuild(projectDir)

      const result = runRebuildScript(projectDir)

      expect(result.status).toBe(1)
      expect(result.stderr).toContain('Electron install retry failed')
      expect(result.stderr).not.toContain(
        'Continuing postinstall because Electron binary installation failed'
      )
    } finally {
      removeTempProject(projectDir)
    }
  })

  it('clears partial Electron package contents before retrying install', () => {
    const projectDir = mkTempProject()

    try {
      writeFakeElectronPackage(projectDir)
      writeFakeElectronGet(projectDir, { logPartialStateBeforeInstall: true })
      writeFakeExtractZip(projectDir, { createExecutable: false })
      writeFakeElectronRebuild(projectDir)
      mkdirSync(join(projectDir, 'node_modules', 'electron', 'dist', 'locales'), {
        recursive: true
      })
      writeFileSync(
        join(projectDir, 'node_modules', 'electron', 'dist', 'locales', 'stale.pak'),
        ''
      )
      writeFileSync(join(projectDir, 'node_modules', 'electron', 'path.txt'), 'stale-path')

      const result = runRebuildScript(projectDir, {
        ORCA_STRICT_ELECTRON_INSTALL: '1'
      })

      expect(result.status).toBe(1)
      expect(readFileSync(join(projectDir, 'electron-get.log'), 'utf8')).toBe(
        'partial cleared\ndownload attempted\n'
      )
    } finally {
      removeTempProject(projectDir)
    }
  })
})

describe('rebuild-native-deps patched node-pty rebuild', () => {
  it.skipIf(process.platform !== 'win32')(
    'repairs a missing ConPTY runtime before probing without recompiling node-pty',
    () => {
      const projectDir = mkTempProject()

      try {
        const rebuildLogPath = join(projectDir, 'electron-rebuild.log')
        writeFakeUsableElectronPackage(projectDir, { platform: 'win32' })
        writeFakeElectronRebuild(projectDir, { logPathEnv: 'ORCA_REBUILD_TEST_LOG' })
        writeFakeLoadableNodePty(projectDir, { nativeDir: '../build/Release/' })
        writeFakeWindowsRegistry(projectDir)
        writeFakeNodePtyConptyPayload(projectDir, process.arch)

        const result = runRebuildScript(projectDir, {
          ORCA_REBUILD_TEST_LOG: rebuildLogPath,
          npm_config_platform: 'win32',
          npm_config_arch: process.arch
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toContain('Restored node-pty ConPTY runtime files')
        expect(result.stdout).toContain(
          'Native modules already load in Electron; skipping rebuild.'
        )
        expect(existsSync(rebuildLogPath)).toBe(false)
      } finally {
        removeTempProject(projectDir)
      }
    }
  )

  it('restores the ConPTY runtime payload after a Windows Electron rebuild', () => {
    const projectDir = mkTempProject()

    try {
      writeFakeUsableElectronPackage(projectDir, { platform: 'win32' })
      writeFakeElectronRebuild(projectDir)
      writeFakeNodePtyConptyPayload(projectDir, 'x64')

      const result = runRebuildScript(
        projectDir,
        { npm_config_platform: 'win32', npm_config_arch: 'x64' },
        ['--platform=win32', '--arch=x64', '--force']
      )

      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('Restored node-pty ConPTY runtime files for win10-x64')
      const runtimeDir = join(projectDir, 'node_modules', 'node-pty', 'build', 'Release', 'conpty')
      expect(readFileSync(join(runtimeDir, 'conpty.dll'), 'utf8')).toBe('conpty.dll x64')
      expect(readFileSync(join(runtimeDir, 'OpenConsole.exe'), 'utf8')).toBe('OpenConsole.exe x64')
    } finally {
      removeTempProject(projectDir)
    }
  })

  it.skipIf(process.platform !== 'win32')(
    'does not rebuild a healthy node-pty when another Windows addon fails its probe',
    () => {
      const projectDir = mkTempProject()

      try {
        const rebuildLogPath = join(projectDir, 'electron-rebuild.log')
        writeFakeUsableElectronPackage(projectDir, { platform: 'win32' })
        writeFakeElectronRebuild(projectDir, { logPathEnv: 'ORCA_REBUILD_TEST_LOG' })
        writeFakeLoadableNodePty(projectDir)
        writeFakeNodePtyConptyPayload(projectDir, process.arch)

        const result = runRebuildScript(projectDir, {
          ORCA_REBUILD_TEST_LOG: rebuildLogPath,
          npm_config_platform: 'win32',
          npm_config_arch: process.arch
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toContain('Rebuilding failed native modules: windows-native-registry')
        const rebuildCall = JSON.parse(readFileSync(rebuildLogPath, 'utf8').trim())
        expect(rebuildCall.onlyModules).toEqual(['windows-native-registry'])
      } finally {
        removeTempProject(projectDir)
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'rebuilds when Electron can load node-pty but patched build artifacts are missing',
    () => {
      const projectDir = mkTempProject()

      try {
        const rebuildLogPath = join(projectDir, 'electron-rebuild.log')
        writeFakeUsableElectronPackage(projectDir)
        writeFakeElectronRebuild(projectDir, { logPathEnv: 'ORCA_REBUILD_TEST_LOG' })
        writeFakeLoadableNodePty(projectDir)
        writeNodePtyPatchFile(projectDir)

        const result = runRebuildScript(projectDir, {
          ORCA_REBUILD_TEST_LOG: rebuildLogPath
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toContain(
          'Patched node-pty build artifacts are missing; rebuilding from source.'
        )

        const rebuildCall = JSON.parse(readFileSync(rebuildLogPath, 'utf8').trim())
        expect(rebuildCall.onlyModules).toEqual(['node-pty'])
        expect(rebuildCall.ignoreModules).toEqual(['cpu-features'])
        expect(rebuildCall.force).toBe(true)
        // The script's projectDir is process.cwd(), which the OS resolves (macOS /var -> /private/var).
        expect(rebuildCall.buildPath).toBe(
          join(realpathSync(projectDir), 'node_modules', `.orca-node-pty-rebuild-${result.pid}`)
        )
        expect(rebuildCall.projectRootPath).toBe(rebuildCall.buildPath)
      } finally {
        removeTempProject(projectDir)
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'keeps pty.node and spawn-helper present at every instant while Electron rebuilds node-pty',
    async () => {
      const projectDir = mkTempProject()

      try {
        const releaseDir = join(projectDir, 'node_modules', 'node-pty', 'build', 'Release')
        writeFakeUsableElectronPackage(projectDir)
        writeFakeElectronRebuild(projectDir)
        writeFakeLoadableNodePty(projectDir, { nativeDir: '../prebuilds/darwin-arm64/' })
        writeNodePtyPatchFile(projectDir)
        mkdirSync(releaseDir, { recursive: true })
        writeFileSync(join(releaseDir, 'pty.node'), 'old')
        writeFileSync(join(releaseDir, 'spawn-helper'), 'old')
        const livePaths = [join(releaseDir, 'pty.node'), join(releaseDir, 'spawn-helper')]
        const watch = await watchPathPresence(livePaths)

        const result = runRebuildScript(projectDir, { ORCA_REBUILD_TEST_BUILD_MS: '300' })
        const presence = await watch.stop()

        expect(result.status, result.stderr).toBe(0)
        expect(presence.polls).toBeGreaterThan(20)
        expect(presence.missing).toEqual([])
        expect(livePaths.map((path) => readFileSync(path, 'utf8'))).toEqual(['rebuilt', 'rebuilt'])
        expect(
          existsSync(join(projectDir, 'node_modules', `.orca-node-pty-rebuild-${result.pid}`))
        ).toBe(false)
      } finally {
        removeTempProject(projectDir)
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'keeps the Electron load-probe fast path once patched node-pty artifacts exist',
    () => {
      const projectDir = mkTempProject()

      try {
        const rebuildLogPath = join(projectDir, 'electron-rebuild.log')
        writeFakeUsableElectronPackage(projectDir)
        writeFakeElectronRebuild(projectDir, { logPathEnv: 'ORCA_REBUILD_TEST_LOG' })
        writeFakeLoadableNodePty(projectDir, { nativeDir: '../build/Release/' })
        writeNodePtyPatchFile(projectDir)
        writePatchedNodePtyBuildArtifacts(projectDir)

        const result = runRebuildScript(projectDir, {
          ORCA_REBUILD_TEST_LOG: rebuildLogPath
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toContain(
          'Native modules already load in Electron; skipping rebuild.'
        )
        expect(existsSync(rebuildLogPath)).toBe(false)
      } finally {
        removeTempProject(projectDir)
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'rebuilds when patched artifacts exist but Electron falls back to node-pty prebuilds',
    () => {
      const projectDir = mkTempProject()

      try {
        const rebuildLogPath = join(projectDir, 'electron-rebuild.log')
        writeFakeUsableElectronPackage(projectDir)
        writeFakeElectronRebuild(projectDir, { logPathEnv: 'ORCA_REBUILD_TEST_LOG' })
        writeFakeLoadableNodePty(projectDir, { nativeDir: '../prebuilds/darwin-arm64/' })
        writeNodePtyPatchFile(projectDir)
        writePatchedNodePtyBuildArtifacts(projectDir)

        const result = runRebuildScript(projectDir, {
          ORCA_REBUILD_TEST_LOG: rebuildLogPath
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toContain('Rebuilding failed native modules: node-pty')
        expect(result.stdout).toContain("expected build/Release so Orca's node-pty patch is active")

        const rebuildCall = JSON.parse(readFileSync(rebuildLogPath, 'utf8').trim())
        expect(rebuildCall.onlyModules).toEqual(['node-pty'])
        expect(rebuildCall.force).toBe(true)
      } finally {
        removeTempProject(projectDir)
      }
    }
  )
})

describe('rebuild-native-deps test cleanup', () => {
  it('refuses to remove the project while a process it spawned is still running', async () => {
    const projectDir = mkTempProject()
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      cwd: projectDir,
      env: { ...process.env, ...pidRecorderEnv(projectDir) },
      stdio: 'ignore'
    })

    try {
      await waitUntil(() => readSpawnedPids(projectDir).includes(child.pid))
      expect(() => removeTempProject(projectDir)).toThrow(
        `Spawned processes outlived the test: ${child.pid}`
      )
    } finally {
      child.kill()
      await waitUntil(() => !isProcessAlive(child.pid))
      removeTempProject(projectDir)
    }
  })
})

function mkTempProject() {
  const projectDir = mkdtempSync(join(tmpdir(), 'orca-rebuild-native-deps-'))
  mkdirSync(join(projectDir, 'config', 'scripts'), { recursive: true })
  copyFileSync(sourceScriptPath, join(projectDir, 'config', 'scripts', 'rebuild-native-deps.mjs'))
  copyFileSync(
    sourceInstallScriptPath,
    join(projectDir, 'config', 'scripts', 'install-electron-package-binary.mjs')
  )
  copyFileSync(
    sourceExtractorCommandPath,
    join(projectDir, 'config', 'scripts', 'electron-archive-extractor-command.mjs')
  )
  copyFileSync(
    sourceStagedRebuildPath,
    join(projectDir, 'config', 'scripts', 'node-pty-staged-rebuild.mjs')
  )
  writeFileSync(
    join(projectDir, PID_RECORDER_FILE),
    `require('node:fs').appendFileSync(${JSON.stringify(join(projectDir, SPAWNED_PIDS_FILE))}, process.pid + '\\n')\n`
  )
  return projectDir
}

// Why: every Node process the rebuild script starts (probe, installer, fake Electron)
// preloads the recorder, so cleanup can tell a live child from a slow Windows unlock.
function pidRecorderEnv(projectDir) {
  const recorderPath = join(projectDir, PID_RECORDER_FILE).replace(/\\/g, '/')
  return {
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--require "${recorderPath}"`]
      .filter(Boolean)
      .join(' ')
  }
}

function readSpawnedPids(projectDir) {
  const logPath = join(projectDir, SPAWNED_PIDS_FILE)
  if (!existsSync(logPath)) {
    return []
  }
  return readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map(Number)
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function removeTempProject(projectDir) {
  const survivors = readSpawnedPids(projectDir).filter(isProcessAlive)
  if (survivors.length > 0) {
    for (const pid of survivors) {
      try {
        process.kill(pid)
      } catch {}
    }
    throw new Error(
      `Spawned processes outlived the test: ${survivors.join(', ')}; left ${projectDir} in place`
    )
  }
  // Why: Windows keeps a just-exited probe's electron.exe (a fresh node.exe copy) locked
  // briefly, often while Defender scans it; rmSync retries EPERM/EBUSY and still throws after.
  rmSync(projectDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

async function waitUntil(predicate, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`Condition not met within ${timeoutMs} ms`)
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 50))
  }
}

function runRebuildScript(projectDir, extraEnv = {}, args = []) {
  const env = {
    ...process.env,
    npm_config_platform: 'linux',
    npm_config_arch: 'x64'
  }
  for (const key of Object.keys(env)) {
    if (
      key.toLowerCase() === 'orca_strict_electron_install' ||
      key.toLowerCase() === 'npm_lifecycle_event'
    ) {
      delete env[key]
    }
  }
  return spawnSync(process.execPath, ['config/scripts/rebuild-native-deps.mjs', ...args], {
    cwd: projectDir,
    encoding: 'utf8',
    env: {
      ...env,
      ...pidRecorderEnv(projectDir),
      ...extraEnv
    }
  })
}

function writeFakeElectronPackage(projectDir) {
  const electronDir = join(projectDir, 'node_modules', 'electron')
  mkdirSync(electronDir, { recursive: true })
  writeFileSync(
    join(electronDir, 'package.json'),
    JSON.stringify({ name: 'electron', version: '41.5.0' })
  )
  writeFileSync(join(electronDir, 'checksums.json'), '{}')
  writeFileSync(
    join(electronDir, 'index.js'),
    `
const fs = require('node:fs')
const path = require('node:path')
const pathFile = path.join(__dirname, 'path.txt')
if (!fs.existsSync(pathFile)) {
  throw new Error('Electron failed to install correctly, please delete node_modules/electron and try installing again')
}
const electronPath = path.join(__dirname, 'dist', fs.readFileSync(pathFile, 'utf8'))
if (!fs.existsSync(electronPath)) {
  throw new Error('Electron failed to install correctly, please delete node_modules/electron and try installing again')
}
module.exports = electronPath
`
  )
}

function writeFakeElectronGet(
  projectDir,
  { downloadRejects = false, logPartialStateBeforeInstall = false } = {}
) {
  const getDir = join(projectDir, 'node_modules', 'electron', 'node_modules', '@electron', 'get')
  mkdirSync(getDir, { recursive: true })
  writeFileSync(
    join(getDir, 'index.js'),
    `
const { appendFileSync, existsSync, mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
exports.downloadArtifact = async function downloadArtifact(details) {
  if (${JSON.stringify(logPartialStateBeforeInstall)}) {
    appendFileSync(
      'electron-get.log',
      existsSync('node_modules/electron/dist') || existsSync('node_modules/electron/path.txt')
        ? 'partial still present\\n'
        : 'partial cleared\\n'
    )
  }
  appendFileSync('electron-get.log', 'download attempted\\n')
  if (${JSON.stringify(downloadRejects)}) {
    throw new Error('download failed')
  }
  mkdirSync(details.cacheRoot, { recursive: true })
  const artifactPath = join(details.cacheRoot, 'electron.zip')
  writeFileSync(artifactPath, 'fake zip')
  return artifactPath
}
`
  )
}

function writeFakeExtractZip(projectDir, { createExecutable }) {
  const extractDir = join(projectDir, 'node_modules', 'electron', 'node_modules', 'extract-zip')
  mkdirSync(extractDir, { recursive: true })
  writeFileSync(
    join(extractDir, 'index.js'),
    `
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
module.exports = async function extract(_zipPath, options) {
  mkdirSync(join(options.dir, 'locales'), { recursive: true })
  if (${JSON.stringify(createExecutable)}) {
    writeFileSync(join(options.dir, 'electron'), '')
    writeFileSync(join(options.dir, 'version'), 'v41.5.0')
  }
}
`
  )
  chmodSync(join(extractDir, 'index.js'), 0o755)
}

function writeFakeUsableElectronPackage(projectDir, { platform = 'linux' } = {}) {
  writeFakeElectronPackage(projectDir)
  const electronDir = join(projectDir, 'node_modules', 'electron')
  const platformExecutable = platform === 'win32' ? 'electron.exe' : 'electron'
  const electronPath = join(electronDir, 'dist', platformExecutable)
  mkdirSync(join(electronDir, 'dist'), { recursive: true })
  writeFileSync(join(electronDir, 'path.txt'), platformExecutable)
  writeFileSync(join(electronDir, 'dist', 'version'), 'v41.5.0')
  if (platform === 'win32') {
    copyFileSync(process.execPath, electronPath)
  } else {
    writeFileSync(
      electronPath,
      `#!/usr/bin/env node
const { spawnSync } = require('node:child_process')

const result = spawnSync(process.execPath, process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit'
})

if (result.error) {
  console.error(result.error.message)
  process.exit(1)
}

process.exit(result.status ?? 0)
`
    )
    chmodSync(electronPath, 0o755)
  }
}

function writeFakeNodePtyConptyPayload(projectDir, arch) {
  const releaseDir = join(projectDir, 'node_modules', 'node-pty', 'build', 'Release')
  mkdirSync(releaseDir, { recursive: true })
  writeFileSync(join(releaseDir, 'conpty.node'), 'native addon')
  const sourceDir = join(
    projectDir,
    'node_modules',
    'node-pty',
    'third_party',
    'conpty',
    '0.1.0',
    `win10-${arch}`
  )
  mkdirSync(sourceDir, { recursive: true })
  writeFileSync(join(sourceDir, 'conpty.dll'), `conpty.dll ${arch}`)
  writeFileSync(join(sourceDir, 'OpenConsole.exe'), `OpenConsole.exe ${arch}`)
}

function writeFakeLoadableNodePty(projectDir, { nativeDir = 'prebuilds/pty' } = {}) {
  const nodePtyDir = join(projectDir, 'node_modules', 'node-pty')
  mkdirSync(join(nodePtyDir, 'lib'), { recursive: true })
  writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = {}\n')
  writeFileSync(
    join(nodePtyDir, 'lib', 'utils.js'),
    `
exports.loadNativeModule = function loadNativeModule(nativeName) {
  return { dir: ${JSON.stringify(nativeDir)}, module: { nativeName } }
}
`
  )
}

function writeFakeWindowsRegistry(projectDir) {
  const registryDir = join(projectDir, 'node_modules', 'windows-native-registry')
  mkdirSync(registryDir, { recursive: true })
  writeFileSync(
    join(registryDir, 'index.js'),
    'exports.HK = { CU: 0x80000001 }; exports.getRegistryKey = () => ({})\n'
  )
}

function writeNodePtyPatchFile(projectDir) {
  mkdirSync(join(projectDir, 'config', 'patches'), { recursive: true })
  writeFileSync(join(projectDir, 'config', 'patches', 'node-pty@1.1.0.patch'), 'patch marker\n')
}

function writePatchedNodePtyBuildArtifacts(projectDir) {
  const buildDir = join(projectDir, 'node_modules', 'node-pty', 'build', 'Release')
  mkdirSync(buildDir, { recursive: true })
  writeFileSync(join(buildDir, 'pty.node'), '')
  if (process.platform === 'darwin') {
    writeFileSync(join(buildDir, 'spawn-helper'), '')
  }
}
