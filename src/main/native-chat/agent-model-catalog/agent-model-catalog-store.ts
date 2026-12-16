// Ours at upstream's path: this build keeps no host model catalog yet (the chat port, ORCA-1718,
// brings it), so an updated CLI has no cached model list to expire.

export const agentModelCatalogStore = {
  expireLaunchScopes(_matches: (agent: string) => boolean): void {}
}
