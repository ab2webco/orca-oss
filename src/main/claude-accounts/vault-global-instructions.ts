import { existsSync, lstatSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Why: from Claude Code 2.1.347 a set CLAUDE_CONFIG_DIR stops ~/.claude/CLAUDE.md and
// ~/.claude/rules from loading; its changelog's remedy is this import plus a rules link.
export const HOME_CLAUDE_MD_IMPORT = '@~/.claude/CLAUDE.md'

const RULES_LINK_TYPE = process.platform === 'win32' ? 'junction' : 'dir'

/**
 * Gives a vault a CLAUDE.md that imports the user's ~/.claude/CLAUDE.md, written only when
 * the vault has none: a CLAUDE.md the user put there stays exactly as it is.
 */
export function ensureVaultClaudeMdImport(vaultAuthPath: string): void {
  try {
    // 'wx' fails on any existing entry, a link included, so a vault's own file is never replaced.
    writeFileSync(join(vaultAuthPath, 'CLAUDE.md'), `${HOME_CLAUDE_MD_IMPORT}\n`, {
      encoding: 'utf-8',
      flag: 'wx'
    })
  } catch {
    // The vault already has a CLAUDE.md, or the write failed: the launch goes on either way.
  }
}

/**
 * Links `<vault>/rules` to ~/.claude/rules so rule files, `paths:` ones included, load as they
 * do at home. Leaves any existing `<vault>/rules` alone.
 */
export function ensureVaultRulesLink(vaultAuthPath: string, homeDir: string): void {
  const homeRules = join(homeDir, '.claude', 'rules')
  if (!existsSync(homeRules)) {
    return
  }
  const linkPath = join(vaultAuthPath, 'rules')
  try {
    lstatSync(linkPath)
    return
  } catch {
    // Nothing there: safe to link below.
  }
  try {
    symlinkSync(homeRules, linkPath, RULES_LINK_TYPE)
  } catch {
    // Best effort: the session still starts, without the home rules.
  }
}
