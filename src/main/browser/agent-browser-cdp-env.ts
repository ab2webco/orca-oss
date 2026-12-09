/**
 * The helper's environment. Orca alone names the CDP target: an inherited AGENT_BROWSER_CDP
 * must not reach any spawn, and the tokened proxy URL goes here because argv is visible to other users.
 */
export function agentBrowserSpawnEnv(overrides?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { AGENT_BROWSER_CDP: _inherited, ...inherited } = process.env
  return { ...inherited, ...overrides }
}

/** agent-browser's handshake error when Orca's CDP proxy refuses its endpoint (wrong or missing token). */
export function isCdpProxyRejectedError(message: string): boolean {
  return /websocket connect failed\b.*\b40[34]\b/i.test(message)
}
