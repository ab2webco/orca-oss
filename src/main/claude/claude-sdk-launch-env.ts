import { applyClaudeEnvPatch } from '../claude-accounts/environment'
import type { ClaudeRuntimeAuthPreparation } from '../claude-accounts/runtime-auth-service'
import { stripInheritedClaudeSessionEnv } from '../pty/claude-session-env'
import { applyGhPrCapShimEnv } from '../pty/gh-pr-cap-shim'

export type ClaudeSdkLaunchAccount = Pick<ClaudeRuntimeAuthPreparation, 'envPatch' | 'stripAuthEnv'>

/** The env a structured Claude session starts with: the base env, run as the pane's account. */
export function claudeSdkLaunchEnv(
  base: NodeJS.ProcessEnv,
  account: ClaudeSdkLaunchAccount,
  shims: {
    /** Orca's userData dir, where the PTY shims live; null leaves PATH as it is. */
    userDataPath: string | null
    platform?: NodeJS.Platform
    applyShims?: typeof applyGhPrCapShimEnv
  }
): Record<string, string> {
  const env: Record<string, string> = {}
  // Why: an Orca started inside a Claude session must not hand the SDK child that session's markers.
  for (const [key, value] of Object.entries(stripInheritedClaudeSessionEnv(base))) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  const patched = applyClaudeEnvPatch(env, account.envPatch, {
    stripAuthEnv: account.stripAuthEnv
  })
  const platform = shims.platform ?? process.platform
  // Why: a chat's Bash tool runs in no Orca PTY, so only this PATH puts the pkill/killall guard
  // (and the gh wrapper every pane has) before the real tools (ORCA-1799). Windows has no guard.
  const applyShims = shims.applyShims ?? applyGhPrCapShimEnv
  if (shims.userDataPath && platform !== 'win32') {
    applyShims(patched, {
      userDataPath: shims.userDataPath,
      platform,
      shellFamily: 'posix'
    })
  }
  return patched
}
