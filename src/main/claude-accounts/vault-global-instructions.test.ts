import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureVaultClaudeMdImport, ensureVaultRulesLink } from './vault-global-instructions'

describe('vault global instructions', () => {
  let root: string
  let home: string
  let vault: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-vault-instructions-'))
    home = join(root, 'home')
    vault = join(root, 'vault')
    mkdirSync(join(home, '.claude'), { recursive: true })
    mkdirSync(vault)
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('writes the import even before the home CLAUDE.md exists, so one added later loads', () => {
    ensureVaultClaudeMdImport(vault)
    ensureVaultClaudeMdImport(vault)

    expect(readFileSync(join(vault, 'CLAUDE.md'), 'utf-8')).toBe('@~/.claude/CLAUDE.md\n')
  })

  it('never replaces a CLAUDE.md link the user made, even a dangling one', () => {
    symlinkSync(join(root, 'elsewhere.md'), join(vault, 'CLAUDE.md'))

    ensureVaultClaudeMdImport(vault)

    expect(lstatSync(join(vault, 'CLAUDE.md')).isSymbolicLink()).toBe(true)
    expect(readlinkSync(join(vault, 'CLAUDE.md'))).toBe(join(root, 'elsewhere.md'))
  })

  it('makes no rules link while the home has no rules folder', () => {
    ensureVaultRulesLink(vault, home)

    expect(existsSync(join(vault, 'rules'))).toBe(false)
  })

  it('links the rules folder once and keeps that link on the next launch', () => {
    mkdirSync(join(home, '.claude', 'rules'))

    ensureVaultRulesLink(vault, home)
    ensureVaultRulesLink(vault, home)

    expect(readlinkSync(join(vault, 'rules'))).toBe(join(home, '.claude', 'rules'))
  })
})
