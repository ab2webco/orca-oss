import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { watchPathPresence } from './path-presence-watch-fixture.mjs'

const sourceScriptPath = fileURLToPath(new URL('./ensure-native-runtime.mjs', import.meta.url))
const SIBLING_MODULES = ['native-rebuild-retry.mjs', 'node-pty-staged-rebuild.mjs']
// Why: outside Windows the script rebuilds node-pty with node-gyp in a staged copy, not `pnpm rebuild` (ORCA-634).
const NODE_PTY_REBUILD_LOG =
  process.platform === 'win32' ? 'pnpm rebuild node-pty\n' : 'node-gyp rebuild staged\n'

// Why all: the script imports its sibling modules, so a staged copy missing one
// fails to resolve before any assertion runs.
function stageRuntimeScripts(projectDir) {
  const scriptsDir = join(projectDir, 'config', 'scripts')
  copyFileSync(sourceScriptPath, join(scriptsDir, 'ensure-native-runtime.mjs'))
  for (const name of SIBLING_MODULES) {
    copyFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), join(scriptsDir, name))
  }
}

describe('ensure-native-runtime', () => {
  it('rechecks Node native modules in fresh child processes after rebuilding', () => {
    const projectDir = mkTempProject()

    try {
      const scriptPath = join(projectDir, 'config', 'scripts', 'ensure-native-runtime.mjs')
      const logPath = join(projectDir, 'native-runtime.log')
      const markerPath = join(projectDir, 'rebuilt.marker')
      const binDir = join(projectDir, 'bin')
      stageRuntimeScripts(projectDir)
      writeFakeNativeModules(projectDir)
      writeFakeRebuilders(projectDir, binDir)

      const result = spawnSync(process.execPath, [scriptPath, '--runtime=node'], {
        cwd: projectDir,
        encoding: 'utf8',
        env: envWithPrependedPath(binDir, {
          ORCA_NATIVE_TEST_LOG: logPath,
          ORCA_NATIVE_TEST_MARKER: markerPath
        })
      })

      expect(result.status, result.stderr).toBe(0)
      const log = readFileSync(logPath, 'utf8')
      expect(log).toContain(NODE_PTY_REBUILD_LOG)
      expect(log.split('\n').filter((line) => line.startsWith('node-pty child '))).toEqual([
        expect.stringMatching(/^node-pty child (?:conpty|pty) marker=false$/),
        expect.stringMatching(/^node-pty child (?:conpty|pty) marker=true$/)
      ])
    } finally {
      rmSync(projectDir, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === 'win32')(
    'rebuilds patched node-pty artifacts even when the Node load check passes',
    () => {
      const projectDir = mkTempProject()

      try {
        const scriptPath = join(projectDir, 'config', 'scripts', 'ensure-native-runtime.mjs')
        const logPath = join(projectDir, 'native-runtime.log')
        const markerPath = join(projectDir, 'rebuilt.marker')
        const binDir = join(projectDir, 'bin')
        stageRuntimeScripts(projectDir)
        writeLoadableNativeModules(projectDir)
        writeNodePtyPatchFile(projectDir)
        writeFakeRebuilders(projectDir, binDir)

        const result = spawnSync(process.execPath, [scriptPath, '--runtime=node'], {
          cwd: projectDir,
          encoding: 'utf8',
          env: envWithPrependedPath(binDir, {
            ORCA_NATIVE_TEST_LOG: logPath,
            ORCA_NATIVE_TEST_MARKER: markerPath
          })
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stderr).toContain(
          'Patched node-pty build artifacts are missing; rebuilding native deps.'
        )
        expect(readFileSync(logPath, 'utf8')).toContain(NODE_PTY_REBUILD_LOG)
      } finally {
        rmSync(projectDir, { recursive: true, force: true })
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'rebuilds when patched artifacts exist but node-pty resolves to prebuilds',
    () => {
      const projectDir = mkTempProject()

      try {
        const scriptPath = join(projectDir, 'config', 'scripts', 'ensure-native-runtime.mjs')
        const logPath = join(projectDir, 'native-runtime.log')
        const markerPath = join(projectDir, 'rebuilt.marker')
        const binDir = join(projectDir, 'bin')
        stageRuntimeScripts(projectDir)
        writeLoadableNativeModules(projectDir)
        writeNodePtyPatchFile(projectDir)
        writePatchedNodePtyBuildArtifacts(projectDir)
        writeFakeRebuilders(projectDir, binDir)

        const result = spawnSync(process.execPath, [scriptPath, '--runtime=node'], {
          cwd: projectDir,
          encoding: 'utf8',
          env: envWithPrependedPath(binDir, {
            ORCA_NATIVE_TEST_LOG: logPath,
            ORCA_NATIVE_TEST_MARKER: markerPath
          })
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stderr).toContain("expected build/Release so Orca's node-pty patch is active")
        expect(readFileSync(logPath, 'utf8')).toContain(NODE_PTY_REBUILD_LOG)
      } finally {
        rmSync(projectDir, { recursive: true, force: true })
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'keeps pty.node and spawn-helper present at every instant while it rebuilds node-pty',
    async () => {
      const projectDir = mkTempProject()

      try {
        const scriptPath = join(projectDir, 'config', 'scripts', 'ensure-native-runtime.mjs')
        const logPath = join(projectDir, 'native-runtime.log')
        const binDir = join(projectDir, 'bin')
        const releaseDir = join(projectDir, 'node_modules', 'node-pty', 'build', 'Release')
        stageRuntimeScripts(projectDir)
        writeLoadableNativeModules(projectDir)
        writeNodePtyPatchFile(projectDir)
        mkdirSync(releaseDir, { recursive: true })
        writeFileSync(join(releaseDir, 'pty.node'), 'old')
        writeFileSync(join(releaseDir, 'spawn-helper'), 'old')
        writeFakeRebuilders(projectDir, binDir)
        const livePaths = [join(releaseDir, 'pty.node'), join(releaseDir, 'spawn-helper')]
        const watch = await watchPathPresence(livePaths)

        const result = spawnSync(process.execPath, [scriptPath, '--runtime=node'], {
          cwd: projectDir,
          encoding: 'utf8',
          env: envWithPrependedPath(binDir, {
            ORCA_NATIVE_TEST_LOG: logPath,
            ORCA_NATIVE_TEST_MARKER: join(projectDir, 'rebuilt.marker'),
            ORCA_NATIVE_TEST_BUILD_MS: '300'
          })
        })
        const presence = await watch.stop()

        expect(result.status, result.stderr).toBe(0)
        expect(presence.polls).toBeGreaterThan(20)
        expect(presence.missing).toEqual([])
        expect(livePaths.map((path) => readFileSync(path, 'utf8'))).toEqual(['rebuilt', 'rebuilt'])
        expect(readdirSync(join(projectDir, 'node_modules'))).toEqual(['node-gyp', 'node-pty'])
      } finally {
        rmSync(projectDir, { recursive: true, force: true })
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    "removes a killed run's staged node-pty copy and keeps a running one's",
    () => {
      const projectDir = mkTempProject()

      try {
        const scriptPath = join(projectDir, 'config', 'scripts', 'ensure-native-runtime.mjs')
        const binDir = join(projectDir, 'bin')
        const nodeModulesDir = join(projectDir, 'node_modules')
        stageRuntimeScripts(projectDir)
        writeLoadableNativeModules(projectDir)
        writeNodePtyPatchFile(projectDir)
        writeFakeRebuilders(projectDir, binDir)
        const exitedPid = spawnSync(process.execPath, ['-e', '']).pid
        const killedRunCopy = `.orca-node-pty-rebuild-${exitedPid}`
        const runningCopy = `.orca-node-pty-rebuild-${process.pid}`
        for (const name of [killedRunCopy, runningCopy]) {
          mkdirSync(join(nodeModulesDir, name, 'node_modules', 'node-pty'), { recursive: true })
        }

        const result = spawnSync(process.execPath, [scriptPath, '--runtime=node'], {
          cwd: projectDir,
          encoding: 'utf8',
          env: envWithPrependedPath(binDir, {
            ORCA_NATIVE_TEST_LOG: join(projectDir, 'native-runtime.log'),
            ORCA_NATIVE_TEST_MARKER: join(projectDir, 'rebuilt.marker')
          })
        })

        expect(result.status, result.stderr).toBe(0)
        expect(readFileSync(join(projectDir, 'native-runtime.log'), 'utf8')).toContain(
          NODE_PTY_REBUILD_LOG
        )
        expect(readdirSync(nodeModulesDir).sort()).toEqual([runningCopy, 'node-gyp', 'node-pty'])
      } finally {
        rmSync(projectDir, { recursive: true, force: true })
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'keeps the fast path when the platform-specific patched artifacts exist',
    () => {
      const projectDir = mkTempProject()

      try {
        const scriptPath = join(projectDir, 'config', 'scripts', 'ensure-native-runtime.mjs')
        const logPath = join(projectDir, 'native-runtime.log')
        const markerPath = join(projectDir, 'rebuilt.marker')
        const binDir = join(projectDir, 'bin')
        stageRuntimeScripts(projectDir)
        writeLoadableNativeModules(projectDir, { nativeDir: '../build/Release/' })
        writeNodePtyPatchFile(projectDir)
        writePatchedNodePtyBuildArtifacts(projectDir)
        writeFakeRebuilders(projectDir, binDir)

        const result = spawnSync(process.execPath, [scriptPath, '--runtime=node'], {
          cwd: projectDir,
          encoding: 'utf8',
          env: envWithPrependedPath(binDir, {
            ORCA_NATIVE_TEST_LOG: logPath,
            ORCA_NATIVE_TEST_MARKER: markerPath
          })
        })

        expect(result.status, result.stderr).toBe(0)
        expect(result.stderr).not.toContain('Patched node-pty build artifacts are missing')
        expect(readFileSync(logPath, 'utf8')).not.toContain('rebuild')
      } finally {
        rmSync(projectDir, { recursive: true, force: true })
      }
    }
  )
})

function mkTempProject() {
  const projectDir = mkdtempSync(join(tmpdir(), 'orca-native-runtime-'))
  mkdirSync(join(projectDir, 'config', 'scripts'), { recursive: true })
  return projectDir
}

function envWithPrependedPath(binDir, extraEnv) {
  const pathKey =
    process.platform === 'win32'
      ? (Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'Path')
      : 'PATH'
  return {
    ...process.env,
    ...extraEnv,
    [pathKey]: `${binDir}${delimiter}${process.env[pathKey] ?? ''}`
  }
}

function writeFakeNativeModules(projectDir) {
  const nodePtyDir = join(projectDir, 'node_modules', 'node-pty')
  mkdirSync(join(nodePtyDir, 'lib'), { recursive: true })

  writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = {}\n')
  writeFileSync(
    join(nodePtyDir, 'lib', 'utils.js'),
    `
const { appendFileSync, existsSync } = require('node:fs')

exports.loadNativeModule = function loadNativeModule(nativeName) {
  const markerExists = existsSync(process.env.ORCA_NATIVE_TEST_MARKER)
  appendFileSync(
    process.env.ORCA_NATIVE_TEST_LOG,
    \`node-pty \${process.argv.includes('--check-only') ? 'child' : 'parent'} \${nativeName} marker=\${markerExists}\\n\`
  )
  if (!markerExists) {
    throw new Error('ABI mismatch sentinel')
  }
}
`
  )
  writeFakeWindowsRegistry(projectDir)
}

function writeLoadableNativeModules(projectDir, { nativeDir = null } = {}) {
  const nodePtyDir = join(projectDir, 'node_modules', 'node-pty')
  mkdirSync(join(nodePtyDir, 'lib'), { recursive: true })

  writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = {}\n')
  writeFileSync(
    join(nodePtyDir, 'lib', 'utils.js'),
    `
const { appendFileSync, existsSync } = require('node:fs')

exports.loadNativeModule = function loadNativeModule(nativeName) {
  const rebuilt = existsSync(process.env.ORCA_NATIVE_TEST_MARKER)
  const dir = ${JSON.stringify(nativeDir)} ??
    (rebuilt ? '../build/Release/' : '../prebuilds/' + process.platform + '-' + process.arch + '/')
  appendFileSync(process.env.ORCA_NATIVE_TEST_LOG, \`node-pty load \${nativeName} dir=\${dir}\\n\`)
  return { dir, module: {} }
}
`
  )
  writeFakeWindowsRegistry(projectDir)
}

function writeFakeWindowsRegistry(projectDir) {
  if (process.platform !== 'win32') {
    return
  }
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

// Why: both fakes rebuild like node-gyp, which deletes build/ before it writes the
// new artifacts, so a rebuild in the live package leaves them missing for a while.
const FAKE_NODE_GYP_REBUILD = `
const { appendFileSync, mkdirSync, rmSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

function rebuildLikeNodeGyp(packageDir) {
  rmSync(join(packageDir, 'build'), { recursive: true, force: true })
  const delayMs = Number(process.env.ORCA_NATIVE_TEST_BUILD_MS ?? 0)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs)
  const releaseDir = join(packageDir, 'build', 'Release')
  mkdirSync(releaseDir, { recursive: true })
  writeFileSync(join(releaseDir, 'pty.node'), 'rebuilt')
  writeFileSync(join(releaseDir, 'spawn-helper'), 'rebuilt')
  writeFileSync(process.env.ORCA_NATIVE_TEST_MARKER, 'rebuilt')
}
`

function writeFakeRebuilders(projectDir, binDir) {
  mkdirSync(binDir, { recursive: true })
  const shimPath = join(binDir, 'pnpm-shim.cjs')
  writeFileSync(
    shimPath,
    `${FAKE_NODE_GYP_REBUILD}
appendFileSync(process.env.ORCA_NATIVE_TEST_LOG, \`pnpm \${process.argv.slice(2).join(' ')}\\n\`)
rebuildLikeNodeGyp(join(process.cwd(), 'node_modules', 'node-pty'))
`
  )

  const posixPnpmPath = join(binDir, 'pnpm')
  writeFileSync(posixPnpmPath, `#!/usr/bin/env node\nrequire(${JSON.stringify(shimPath)})\n`)
  chmodSync(posixPnpmPath, 0o755)
  writeFileSync(
    join(binDir, 'pnpm.cmd'),
    `@echo off\r\n"${process.execPath}" "%~dp0\\pnpm-shim.cjs" %*\r\n`
  )

  const nodeGypDir = join(projectDir, 'node_modules', 'node-gyp', 'bin')
  mkdirSync(nodeGypDir, { recursive: true })
  writeFileSync(
    join(nodeGypDir, 'node-gyp.js'),
    `${FAKE_NODE_GYP_REBUILD}
const where = /[\\\\/]\\.orca-node-pty-rebuild-\\d+[\\\\/]/.test(process.cwd()) ? 'staged' : 'in-place'
appendFileSync(process.env.ORCA_NATIVE_TEST_LOG, \`node-gyp \${process.argv.slice(2).join(' ')} \${where}\\n\`)
rebuildLikeNodeGyp(process.cwd())
`
  )
}
