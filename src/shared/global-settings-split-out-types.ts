import type { ClaudeAgentTeamsSettings } from './claude-agent-teams-settings-types'
import type { GlobalSettings as UpstreamGlobalSettings } from './settings/global-settings-types'
import type { SidebarListSettings } from './sidebar-list-settings-types'
import type { TerminalScrollSettings } from './terminal/appearance/terminal-scroll-settings'
import type { AgentWorkspaceTrustSettings } from './agent-launch/permissions/agent-workspace-trust-decision'

// Why: upstream v1.4.304 settings its copied chat code reads; the types stay upstream's (ORCA-1718).
type UpstreamChatSettings = Pick<
  UpstreamGlobalSettings,
  | 'agentDefaultSurface'
  | 'agentDefaultSurfaceChosen'
  | 'agentLaunchChoices'
  | 'agentPermissionDefault'
  | 'agentPermissionOverrides'
  | 'automaticAccountSwitching'
  | 'botsEnabled'
  | 'browserDefaultProfileIdByHostId'
  | 'checkAgentCliUpdates'
  | 'followSymlinkedDirectories'
  | 'machineName'
  | 'nativeChatAppearance'
  | 'nativeChatAutoContinueAfterUsageLimit'
  | 'nativeChatComposerDetails'
  | 'nativeChatComposerMarkdown'
  | 'nativeChatComposerSpellcheck'
  | 'nativeChatLinkPreviews'
  | 'nativeChatOpenedPullRequests'
  | 'nativeChatPermissionMode'
  | 'nativeChatProviders'
  | 'nativeChatResumeWorkOnRestart'
>

// Why the intersection: these settings live in their own modules to keep global-settings-types under max-lines.
export type SplitOutSettings = SidebarListSettings &
  ClaudeAgentTeamsSettings &
  UpstreamChatSettings &
  TerminalScrollSettings &
  AgentWorkspaceTrustSettings
