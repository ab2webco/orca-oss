import { readdirSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'

/** Orca's userData folder, or null where the app environment is not set up (a CLI run, a bare test). */
export function userDataPathOrNull(): string | null {
  try {
    return getAppEnvironment().getPath('userData')
  } catch {
    return null
  }
}

/** The config dirs of Orca's managed Claude accounts (`<userData>/claude-accounts/<id>/auth`). */
export async function listClaudeProfileHomesAsync(dataRoot: string | null): Promise<string[]> {
  if (!dataRoot) {
    return []
  }
  const root = join(dataRoot, 'claude-accounts')
  const ids = await readdir(root, { withFileTypes: true }).catch(() => [])
  return ids.filter((entry) => entry.isDirectory()).map((entry) => join(root, entry.name, 'auth'))
}

export function listClaudeProfileHomes(dataRoot: string | null): string[] {
  if (!dataRoot) {
    return []
  }
  const root = join(dataRoot, 'claude-accounts')
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(root, entry.name, 'auth'))
  } catch {
    return []
  }
}

// Why: our startup hydrates process.env from the login shell, so it already holds that capture.
export async function resolveLoginShellEnvironment(_options?: {
  cachedOnly?: boolean
}): Promise<NodeJS.ProcessEnv> {
  return process.env
}
