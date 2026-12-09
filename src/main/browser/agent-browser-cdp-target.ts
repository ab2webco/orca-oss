import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let configDir: Promise<string> | null = null

/**
 * Names Orca's tokened proxy as the helper's `cdp` in a config file only this user can read.
 * A configured cdp beats launch settings from the caller, the user's env or config and
 * HTTP(S)_PROXY, as `--cdp` did; AGENT_BROWSER_CDP loses to them on a fresh session, and argv
 * would show the token to other users. Returns the path to pass as AGENT_BROWSER_CONFIG.
 */
export async function writeAgentBrowserCdpConfig(endpoint: string): Promise<string> {
  // mkdtemp makes a 0700 directory; on Windows the per-user temp dir carries the user's ACL.
  configDir ??= mkdtemp(join(tmpdir(), 'orca-agent-browser-'))
  const path = join(await configDir, `${randomBytes(8).toString('hex')}.json`)
  await writeFile(path, JSON.stringify({ cdp: endpoint }), { mode: 0o600, flag: 'wx' })
  return path
}

export async function removeAgentBrowserCdpConfig(path: string): Promise<void> {
  await rm(path, { force: true })
}

/** The helper's environment: Orca alone names the CDP target, so inherited target settings are dropped. */
export function agentBrowserSpawnEnv(overrides?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const {
    AGENT_BROWSER_CDP: _inheritedCdp,
    AGENT_BROWSER_CONFIG: _inheritedConfig,
    ...inherited
  } = process.env
  return { ...inherited, ...overrides }
}

/** agent-browser's handshake error when Orca's CDP proxy refuses its endpoint (wrong or missing token). */
export function isCdpProxyRejectedError(message: string): boolean {
  return /websocket connect failed\b.*\b40[34]\b/i.test(message)
}
