import type { CodexRuntimeHookOptions } from './hook-service'

/** Marks a pane Orca launched for a lead's member, which no one watches as it starts (ORCA-1734). */
export const ORCA_MEMBER_LAUNCH_ENV = 'ORCA_MEMBER_LAUNCH'

/** A member's Codex copies only the hooks the user reviewed, so it never starts on "Hooks need review". */
export function codexRuntimeHookOptionsFor(
  launchEnv: Record<string, string | undefined> | undefined
): CodexRuntimeHookOptions {
  return launchEnv?.[ORCA_MEMBER_LAUNCH_ENV] === '1' ? { reviewedUserHooksOnly: true } : {}
}
