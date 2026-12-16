import type { SFTPWrapper } from 'ssh2'
import { getConfigPath, type ClaudeCompatibleHookSettings } from '../hook-settings'
import {
  refreshClaudeAgentView,
  removeClaudeAgentView,
  removeClaudeAgentViewRemote
} from './agent-view-install'
import {
  listClaudeProfileHomes,
  listClaudeProfileHomesAsync,
  userDataPathOrNull
} from './agent-view-profile-homes'

type AgentViewHookOptions = { agent: string; settings: ClaudeCompatibleHookSettings }

// Why: the home config and each account profile's config carry their own keybinding file.
export async function refreshClaudeAgentViewEverywhere(
  options: AgentViewHookOptions
): Promise<void> {
  if (options.agent !== 'claude') {
    return
  }
  const { settings } = options
  const profiles = await listClaudeProfileHomesAsync(userDataPathOrNull())
  for (const configDir of [undefined, ...profiles]) {
    await refreshClaudeAgentView(getConfigPath(settings, configDir)).catch((error: unknown) => {
      console.warn('[agent-hooks] Claude agent view refresh failed', error)
    })
  }
}

export function removeClaudeAgentViewEverywhere(options: AgentViewHookOptions): void {
  if (options.agent !== 'claude') {
    return
  }
  const { settings } = options
  for (const configDir of [undefined, ...listClaudeProfileHomes(userDataPathOrNull())]) {
    removeClaudeAgentView(getConfigPath(settings, configDir))
  }
}

export async function retireRemoteClaudeAgentView(
  options: AgentViewHookOptions,
  sftp: SFTPWrapper,
  remoteConfigPath: string
): Promise<void> {
  if (options.agent !== 'claude') {
    return
  }
  await removeClaudeAgentViewRemote(sftp, remoteConfigPath).catch((error: unknown) => {
    console.warn('[agent-hooks] Remote Claude agent view migration failed', error)
  })
}
