import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  DECLARATION_FILES,
  missingDeclarations,
  ptyCommand,
  seededConfig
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
