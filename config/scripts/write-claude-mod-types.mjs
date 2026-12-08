#!/usr/bin/env node
/**
 * Writes the orca-game mod's `.claude-plugin/types/` with the installed Claude Code, so CI can
 * type-check the mod (ORCA-1083). No command writes them: Claude Code lays them when an
 * interactive session loads a `--plugin-dir` folder, and it does so before its login screen. This
 * starts one under a pty with a throwaway config (onboarding done, folder trusted, no credentials),
 * waits for the files and stops it. If a release stops writing them before login, this fails and
 * names the missing files; the typecheck ratchet refuses to run without them.
 */

import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const MOD_DIR = 'resources/claude-plugins/orca-game'
export const DECLARATION_FILES = [
  'claude-code/index.d.ts',
  'claude-code-tools/index.d.ts',
  'claude-code-mcp/index.d.ts',
  'tsconfig.json'
]
const TIMEOUT_MS = 60_000
const POLL_MS = 250
const STOP_MS = 5_000
const CREDENTIAL_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']

/** The declaration files not yet written, or written by another Claude Code than `version`. */
export function missingDeclarations(typesDir, version) {
  return DECLARATION_FILES.filter((file) => {
    const path = join(typesDir, file)
    if (!existsSync(path)) {
      return true
    }
    if (file !== 'claude-code/index.d.ts') {
      return false
    }
    const firstLine = readFileSync(path, 'utf8').split('\n', 1)[0]
    return firstLine !== `// Written by Claude Code ${version}.`
  })
}

/** A config with onboarding done and the mod folder trusted, so the TUI goes straight to loading. */
export function seededConfig(modDir) {
  return {
    hasCompletedOnboarding: true,
    theme: 'dark',
    projects: { [modDir]: { hasTrustDialogAccepted: true } }
  }
}

/** The pty wrapper per platform: util-linux and BSD `script` take their arguments differently. */
export function ptyCommand(platform) {
  if (platform === 'linux') {
    return ['script', ['-qec', 'claude --plugin-dir .', '/dev/null']]
  }
  if (platform === 'darwin') {
    return ['script', ['-q', '/dev/null', 'claude', '--plugin-dir', '.']]
  }
  throw new Error(`no pty wrapper for ${platform}: generate the mod types on Linux or macOS`)
}

function installedVersion() {
  const result = spawnSync('claude', ['--version'], { encoding: 'utf8' })
  const version = /^(\d+\.\d+\.\d+)/.exec(result.stdout ?? '')?.[1]
  if (!version) {
    throw new Error(`could not read the installed Claude Code version: ${result.stderr}`)
  }
  return version
}

function sizesOf(typesDir) {
  return DECLARATION_FILES.map((file) => statSync(join(typesDir, file)).size).join(',')
}

function killGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // Already gone.
  }
}

/**
 * Kills claude, then its pty wrapper. `script` starts claude in a session of its own, so the
 * wrapper's group misses it and claude writes its config dir while it shuts down (ORCA-1647).
 */
async function stopPty(child) {
  const exited = new Promise((done) =>
    child.exitCode === null && child.signalCode === null ? child.once('exit', done) : done()
  )
  const children = spawnSync('pgrep', ['-P', String(child.pid)], { encoding: 'utf8' }).stdout
  for (const pid of children.split('\n').filter(Boolean)) {
    killGroup(Number(pid))
  }
  // Why wait: `script` exits only after it reaps claude, so its exit proves claude wrote its last.
  const reaped = await Promise.race([
    exited.then(() => true),
    new Promise((done) => setTimeout(done, STOP_MS, false).unref())
  ])
  if (!reaped) {
    killGroup(child.pid)
    await exited
  }
}

export async function writeTypes(modDir, version, baseEnv = process.env) {
  const typesDir = join(modDir, '.claude-plugin', 'types')
  rmSync(typesDir, { recursive: true, force: true })
  const configDir = mkdtempSync(join(tmpdir(), 'orca-mod-types-'))
  writeFileSync(join(configDir, '.claude.json'), JSON.stringify(seededConfig(modDir)))
  const env = {
    ...baseEnv,
    CLAUDE_CONFIG_DIR: configDir,
    DISABLE_AUTOUPDATER: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
  }
  for (const name of CREDENTIAL_ENV) {
    delete env[name]
  }
  const [command, args] = ptyCommand(process.platform)
  const child = spawn(command, args, { cwd: modDir, env, detached: true, stdio: 'ignore' })
  try {
    const deadline = Date.now() + TIMEOUT_MS
    let lastSizes = ''
    while (Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, POLL_MS))
      if (missingDeclarations(typesDir, version).length > 0) {
        continue
      }
      // Why the second look: a file that exists may still be mid-write.
      const sizes = sizesOf(typesDir)
      if (sizes === lastSizes) {
        return []
      }
      lastSizes = sizes
    }
    return missingDeclarations(typesDir, version)
  } finally {
    await stopPty(child)
    try {
      rmSync(configDir, { recursive: true, force: true })
    } catch (error) {
      // Why not fail: a leftover temp dir harms nothing, a red typecheck drops a PR from the queue.
      console.warn(
        `::warning::could not remove the throwaway Claude config ${configDir}: ${String(error)}`
      )
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const modDir = realpathSync(resolve(process.argv[2] ?? MOD_DIR))
  const version = installedVersion()
  const missing = await writeTypes(modDir, version)
  if (missing.length > 0) {
    console.error(
      `::error::Claude Code ${version} did not write the mod declarations within ${TIMEOUT_MS / 1000} s: ` +
        `${missing.map((file) => `.claude-plugin/types/${file}`).join(', ')}. It lays them when an ` +
        'interactive session loads a --plugin-dir folder, before login; a release that changed that ' +
        'order breaks this step.'
    )
    process.exit(1)
  }
  console.log(`Claude Code ${version} wrote ${MOD_DIR}/.claude-plugin/types/.`)
}
