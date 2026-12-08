import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Why: like node-gyp, the fake deletes build/ before writing new artifacts, so an
// in-place rebuild leaves the live ones missing for ORCA_REBUILD_TEST_BUILD_MS.
export function writeFakeElectronRebuild(projectDir, { logPathEnv = null } = {}) {
  const rebuildDir = join(projectDir, 'node_modules', '@electron', 'rebuild')
  mkdirSync(rebuildDir, { recursive: true })
  writeFileSync(join(rebuildDir, 'package.json'), JSON.stringify({ type: 'module' }))
  writeFileSync(
    join(rebuildDir, 'index.js'),
    `
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export async function rebuild(options) {
  const logPath = ${logPathEnv ? `process.env[${JSON.stringify(logPathEnv)}]` : 'undefined'}
  if (logPath) {
    appendFileSync(
      logPath,
      JSON.stringify({
        arch: options.arch,
        buildPath: options.buildPath,
        electronVersion: options.electronVersion,
        force: options.force,
        ignoreModules: options.ignoreModules,
        onlyModules: options.onlyModules,
        platform: options.platform,
        projectRootPath: options.projectRootPath
      }) + '\\n'
    )
  }
  const packageDir = join(options.buildPath, 'node_modules', 'node-pty')
  if (!options.onlyModules.includes('node-pty') || !existsSync(packageDir)) {
    return
  }
  rmSync(join(packageDir, 'build'), { recursive: true, force: true })
  await sleep(Number(process.env.ORCA_REBUILD_TEST_BUILD_MS ?? 0))
  const releaseDir = join(packageDir, 'build', 'Release')
  mkdirSync(releaseDir, { recursive: true })
  const artifacts = options.platform === 'win32' ? ['conpty.node'] : ['pty.node', 'spawn-helper']
  for (const artifact of artifacts) {
    writeFileSync(join(releaseDir, artifact), 'rebuilt')
  }
}
`
  )
}
