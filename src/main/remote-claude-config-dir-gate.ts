import { parseVaultConfig } from './claude/hook-service-vault-statusline'
import { applyGuestPreCompactGate, hasPreCompactGate } from './claude/precompact-gate-install'
import { getSshFilesystemProvider } from './providers/ssh-filesystem-dispatch'
import { readRemoteTextFile, resolveRemoteHome } from './remote-agent-trust-presets'
import { normalizeRuntimePathSeparators } from '../shared/cross-platform-path'

function resolveConfigDir(raw: string | undefined, home: string): string | null {
  const dir = raw?.trim() ? normalizeRuntimePathSeparators(raw.trim()).replace(/\/+$/, '') : ''
  if (dir === '~' || dir.startsWith('~/')) {
    return `${home}${dir.slice(1)}`
  }
  return dir.startsWith('/') ? dir : null
}

/**
 * Carries the SSH host's PreCompact gate into a pane's custom CLAUDE_CONFIG_DIR, whose settings.json
 * installRemote never writes (ORCA-1595). Only a gated home counts: installRemote gates it once the
 * host's probed claude takes the entry and the script is on the host. No window seed: a remote
 * config dir is the person's own, not a managed account. False when the dir is left as it was.
 */
export async function ensureRemoteConfigDirPreCompactGate(args: {
  connectionId: string
  configDir: string | undefined
}): Promise<boolean> {
  if (!args.configDir?.trim()) {
    return false
  }
  const home = await resolveRemoteHome(args.connectionId)
  const fsProvider = getSshFilesystemProvider(args.connectionId)
  const configDir = home ? resolveConfigDir(args.configDir, home) : null
  if (!home || !fsProvider || !configDir || configDir === `${home}/.claude`) {
    return false
  }
  const homeSettings = await readRemoteTextFile(fsProvider, `${home}/.claude/settings.json`)
  const homeConfig = parseVaultConfig(homeSettings || null)
  if (!homeConfig || !hasPreCompactGate(homeConfig)) {
    return false
  }
  const settingsPath = `${configDir}/settings.json`
  const current = await readRemoteTextFile(fsProvider, settingsPath)
  // Why: an unreadable settings.json is the person's to fix; rewriting it would drop their keys.
  const config = parseVaultConfig(current || null)
  if (!config) {
    return false
  }
  const next = applyGuestPreCompactGate(config)
  if (JSON.stringify(next) === JSON.stringify(config)) {
    return true
  }
  await fsProvider.createDir(configDir)
  await fsProvider.writeFile(settingsPath, `${JSON.stringify(next, null, 2)}\n`)
  return true
}
