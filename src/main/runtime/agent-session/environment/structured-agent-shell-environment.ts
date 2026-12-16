// Ours at upstream's path: startup already merges the login shell's PATH into process.env
// (startup/hydrate-shell-path.ts), so the host shell environment is this process's own.

export async function hostShellEnvironment(_cachedOnly = false): Promise<NodeJS.ProcessEnv> {
  return { ...process.env }
}
