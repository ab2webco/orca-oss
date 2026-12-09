import { rmSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const liveConfigs = new Set<string>()

/**
 * Names Orca's tokened proxy as the helper's `cdp` in a config file only this user can read.
 * A configured cdp beats launch settings from the caller, the user's env or config and
 * HTTP(S)_PROXY, as `--cdp` did; AGENT_BROWSER_CDP loses to them on a fresh session, and argv
 * would show the token to other users. Returns the path to pass as AGENT_BROWSER_CONFIG.
 */
export async function writeAgentBrowserCdpConfig(endpoint: string): Promise<string> {
  // One 0700 directory per session, so a temp cleaner removing one cannot break later sessions;
  // on Windows the per-user temp dir carries the user's ACL.
  const dir = await mkdtemp(join(tmpdir(), 'orca-agent-browser-'))
  const path = join(dir, 'config.json')
  try {
    await writeFile(path, JSON.stringify({ cdp: endpoint }), { mode: 0o600, flag: 'wx' })
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  liveConfigs.add(path)
  return path
}

/** Best-effort: a scanner holding the file (EBUSY/EPERM on Windows) must not fail session teardown. */
export async function removeAgentBrowserCdpConfig(path: string): Promise<void> {
  // Only a path this module created, since its whole directory goes.
  if (!liveConfigs.delete(path)) {
    return
  }
  await rm(dirname(path), { recursive: true, force: true }).catch(() => {})
}

/** Quit does not await session teardown, so remove every live config before the process exits. */
export function removeAllAgentBrowserCdpConfigsSync(): void {
  for (const path of liveConfigs) {
    try {
      rmSync(dirname(path), { recursive: true, force: true })
    } catch {
      // Best-effort at quit; the token it holds belongs to a proxy that is stopping.
    }
  }
  liveConfigs.clear()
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
