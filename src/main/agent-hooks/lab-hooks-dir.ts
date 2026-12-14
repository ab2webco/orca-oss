import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Orca Lab's own Claude script folder, beside upstream Orca's ~/.orca/agent-hooks. Upstream claims a
 * hook or statusLine only when its script sits in a folder named exactly `agent-hooks`, so it never
 * writes here nor takes a slot that points here (ORCA-1733).
 */
export const LAB_HOOKS_DIR_NAME = 'lab-hooks'

export function getLabManagedScriptPath(scriptFileName: string): string {
  return join(homedir(), '.orca', LAB_HOOKS_DIR_NAME, scriptFileName)
}

export function getRemoteLabManagedScriptPath(remoteHome: string, scriptFileName: string): string {
  return `${remoteHome.replace(/\/$/, '')}/.orca/${LAB_HOOKS_DIR_NAME}/${scriptFileName}`
}
