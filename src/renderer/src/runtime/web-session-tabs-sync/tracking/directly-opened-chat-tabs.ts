// ORCA-1718 stand-in: our build records no directly opened host chats, so there is nothing to forget.
export function forgetDirectlyOpenedChat(
  _environmentId: string,
  _worktreeId: string,
  _sessionId: string,
  _tabId?: string
): void {}
