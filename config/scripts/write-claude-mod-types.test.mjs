import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DECLARATION_FILES,
  missingDeclarations,
  ptyCommand,
  seededConfig,
  writeTypes
} from './write-claude-mod-types.mjs'

// ORCA-1083: CI writes the mod's declarations from the pinned Claude Code, so a stale or partial
// set must read as missing, never as done.
describe('write-claude-mod-types', () => {
  let typesDir

  beforeEach(() => {
    typesDir = mkdtempSync(join(tmpdir(), 'orca-mod-types-test-'))
  })

  afterEach(() => {
    rmSync(typesDir, { recursive: true, force: true })
  })

  function lay(version) {
    for (const file of DECLARATION_FILES) {
      mkdirSync(dirname(join(typesDir, file)), { recursive: true })
      writeFileSync(join(typesDir, file), `// Written by Claude Code ${version}.\nexport {}\n`)
    }
  }

  it('names every file before the engine wrote any', () => {
    expect(missingDeclarations(typesDir, '2.1.319')).toEqual(DECLARATION_FILES)
  })

  it('names nothing once the installed version wrote them all', () => {
    lay('2.1.319')
    expect(missingDeclarations(typesDir, '2.1.319')).toEqual([])
  })

  it('reads declarations another Claude Code wrote as missing', () => {
    lay('2.1.337')
    expect(missingDeclarations(typesDir, '2.1.319')).toEqual(['claude-code/index.d.ts'])
  })

  it('names the one file still to come', () => {
    lay('2.1.319')
    rmSync(join(typesDir, 'claude-code-tools/index.d.ts'))
    expect(missingDeclarations(typesDir, '2.1.319')).toEqual(['claude-code-tools/index.d.ts'])
  })

  it('trusts the mod folder and skips onboarding in the throwaway config', () => {
    const config = seededConfig('/repo/resources/claude-plugins/orca-game')
    expect(config.hasCompletedOnboarding).toBe(true)
    expect(config.projects['/repo/resources/claude-plugins/orca-game']).toEqual({
      hasTrustDialogAccepted: true
    })
  })

  it('wraps claude in the pty each platform spells, and refuses Windows', () => {
    expect(ptyCommand('linux')).toEqual(['script', ['-qec', 'claude --plugin-dir .', '/dev/null']])
    expect(ptyCommand('darwin')).toEqual([
      'script',
      ['-q', '/dev/null', 'claude', '--plugin-dir', '.']
    ])
    expect(() => ptyCommand('win32')).toThrow(/Linux or macOS/)
  })
})

// ORCA-1647: `script` starts claude in a session of its own, and claude writes into its config dir
// while it shuts down on the pty's hangup. This stand-in keeps writing there after the hangup, so a
// stop that misses it fails the config dir's removal with ENOTEMPTY.
const FAKE_CLAUDE = `#!/usr/bin/env node
const { chmodSync, mkdirSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const configDir = process.env.CLAUDE_CONFIG_DIR
// Why: a deep tree keeps the removal busy below the top level while the writer adds to it.
mkdirSync(join(configDir, 'cache'))
for (let i = 0; i < 2000; i++) writeFileSync(join(configDir, 'cache', String(i)), '')
let written = 0
process.on('SIGHUP', () => {
  setInterval(() => writeFileSync(join(configDir, 'shutdown-' + written++), ''), 2)
})
if (process.env.FAKE_LOCKED) {
  mkdirSync(join(configDir, 'locked'))
  writeFileSync(join(configDir, 'locked', 'file'), '')
  chmodSync(join(configDir, 'locked'), 0o500)
}
for (const file of JSON.parse(process.env.FAKE_DECLARATIONS)) {
  mkdirSync(dirname(join('.claude-plugin/types', file)), { recursive: true })
  writeFileSync(join('.claude-plugin/types', file), '// Written by Claude Code 2.1.319.\\n')
}
writeFileSync('fake-claude.json', JSON.stringify({ pid: process.pid, configDir }))
setInterval(() => {}, 1000)
`

describe.skipIf(process.platform === 'win32')('write-claude-mod-types stopping claude', () => {
  let root
  let fake
  let env

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-mod-types-stop-'))
    mkdirSync(join(root, 'bin'))
    mkdirSync(join(root, 'mod'))
    writeFileSync(join(root, 'bin', 'claude'), FAKE_CLAUDE)
    chmodSync(join(root, 'bin', 'claude'), 0o755)
    fake = undefined
    env = {
      ...process.env,
      PATH: `${join(root, 'bin')}:${process.env.PATH}`,
      FAKE_DECLARATIONS: JSON.stringify(DECLARATION_FILES)
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    try {
      process.kill(fake.pid, 'SIGKILL')
    } catch {
      // Stopped by the script, as it should be.
    }
    rmSync(root, { recursive: true, force: true })
    if (fake && existsSync(join(fake.configDir, 'locked'))) {
      chmodSync(join(fake.configDir, 'locked'), 0o700)
    }
    if (fake) {
      rmSync(fake.configDir, { recursive: true, force: true })
    }
  })

  function alive(pid) {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  async function run() {
    const missing = writeTypes(join(root, 'mod'), '2.1.319', env)
    await missing.catch(() => {})
    fake = JSON.parse(readFileSync(join(root, 'mod', 'fake-claude.json'), 'utf8'))
    return missing
  }

  it('stops claude before it removes the config dir claude still writes into', async () => {
    await expect(run()).resolves.toEqual([])
    expect(alive(fake.pid)).toBe(false)
    expect(existsSync(fake.configDir)).toBe(false)
  }, 20_000)

  // Why not as root: root removes the read-only folder's file anyway.
  it.skipIf(process.getuid?.() === 0)(
    'warns instead of failing when the config dir stays',
    async () => {
      env.FAKE_LOCKED = '1'
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      await expect(run()).resolves.toEqual([])
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/^::warning::could not remove the throwaway Claude config /)
      )
    },
    20_000
  )
})
