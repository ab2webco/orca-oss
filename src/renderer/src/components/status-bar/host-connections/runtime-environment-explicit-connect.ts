// ORCA-1718 stand-in: only a chat on a remote runtime host offers Reconnect, and our build opens
// those as terminal chats, so no structured chat reaches this.
export async function connectRuntimeHostAndReloadProjects(
  _environmentId: string,
  _failureMessage?: string | null
): Promise<boolean> {
  return false
}
