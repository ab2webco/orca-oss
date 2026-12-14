// ORCA-1718 stand-in: no surface switch is offered on our build, so both targets stay empty.
export type AiVaultSessionSurfaceSwitchTargets = {
  /** Where the resumed chat opens, or null when it is not offered. */
  resumeInNewChatWorkspaceId: string | null
  /** Where the terminal fork opens, or null when it is not offered. */
  resumeInNewCliWorktreeId: string | null
}

export function resolveAiVaultSessionSurfaceSwitchTargets(
  _session: unknown,
  _resumeState: unknown,
  _resumeInChat: unknown
): AiVaultSessionSurfaceSwitchTargets {
  return { resumeInNewChatWorkspaceId: null, resumeInNewCliWorktreeId: null }
}
