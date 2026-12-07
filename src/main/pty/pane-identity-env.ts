/** Env keys that name the Orca pane a shell belongs to; only the spawn request may set them. */
export const PANE_IDENTITY_ENV_KEYS = [
  'ORCA_PANE_KEY',
  'ORCA_TAB_ID',
  'ORCA_WORKTREE_ID',
  'ORCA_WORKTREE_SLUG',
  'ORCA_AGENT_LAUNCH_TOKEN'
] as const

/** Return a copy of an inherited environment without another pane's identity. */
export function stripInheritedPaneIdentityEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // Why: a host process started from an Orca terminal carries that pane's
  // identity; a new shell must not claim it. Caller/renderer env still wins.
  const next = { ...env }
  for (const key of PANE_IDENTITY_ENV_KEYS) {
    delete next[key]
  }
  return next
}
