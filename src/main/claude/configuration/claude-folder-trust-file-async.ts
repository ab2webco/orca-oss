// Ours at upstream's path: only the global config file the Claude auto-update admission reads.
// Upstream's folder-trust writes need its runtime-auth layer; Claude's own rules are kept.

import { stat } from 'node:fs/promises'
import { join } from 'node:path'

type ClaudeConfigEnv = {
  CLAUDE_CONFIG_DIR?: string
  CLAUDE_CODE_CUSTOM_OAUTH_URL?: string
} & Record<string, string | undefined>

/** Claude Code reads a legacy `.config.json` in its config folder ahead of `.claude.json` when it has content. */
export async function resolveClaudeGlobalConfigFileAsync(args: {
  env: ClaudeConfigEnv
  homeDir: string
  style: 'posix'
}): Promise<string> {
  const configDir = args.env.CLAUDE_CONFIG_DIR || undefined
  const suffix = args.env.CLAUDE_CODE_CUSTOM_OAUTH_URL ? '-custom-oauth' : ''
  const legacyFile = join(
    (configDir ?? join(args.homeDir, '.claude')).normalize('NFC'),
    '.config.json'
  )
  const primaryFile = join(configDir || args.homeDir, `.claude${suffix}.json`)
  const legacy = await stat(legacyFile).catch(() => null)
  return legacy?.isFile() && legacy.size > 0 ? legacyFile : primaryFile
}
