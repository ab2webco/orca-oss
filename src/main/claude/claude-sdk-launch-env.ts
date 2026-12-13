import { applyClaudeEnvPatch } from '../claude-accounts/environment'
import type { ClaudeRuntimeAuthPreparation } from '../claude-accounts/runtime-auth-service'
import { stripInheritedClaudeSessionEnv } from '../pty/claude-session-env'

export type ClaudeSdkLaunchAccount = Pick<ClaudeRuntimeAuthPreparation, 'envPatch' | 'stripAuthEnv'>

/** The env a structured Claude session starts with: the base env, run as the pane's account. */
export function claudeSdkLaunchEnv(
  base: NodeJS.ProcessEnv,
  account: ClaudeSdkLaunchAccount
): Record<string, string> {
  const env: Record<string, string> = {}
  // Why: an Orca started inside a Claude session must not hand the SDK child that session's markers.
  for (const [key, value] of Object.entries(stripInheritedClaudeSessionEnv(base))) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  return applyClaudeEnvPatch(env, account.envPatch, { stripAuthEnv: account.stripAuthEnv })
}
