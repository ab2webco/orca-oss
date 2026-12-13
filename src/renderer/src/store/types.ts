import type { RepoSlice } from './slices/repos'
import type { SparsePresetsSlice } from './slices/sparse-presets'
import type { WorktreeSlice } from './slices/worktrees'
import type { TerminalSlice } from './slices/terminals'
import type { TabsSlice } from './slices/tabs'
import type { UISlice } from './slices/ui'
import type { SettingsSlice } from './slices/settings'
import type { KeybindingsSlice } from './slices/keybindings'
import type { GitHubSlice } from './slices/github'
import type { HostedReviewSlice } from './slices/hosted-review'
import type { LinearSlice } from './slices/linear'
import type { PlaneSlice } from './slices/plane'
import type { PreflightSlice } from './slices/preflight'
import type { JiraSlice } from './slices/jira'
import type { EditorSlice } from './slices/editor'
import type { StatsSlice } from './slices/stats'
import type { MemorySlice } from './slices/memory'
import type { WorkspaceSpaceSlice } from './slices/workspace-space'
import type {
  ClaudeUsageSlice,
  CodexUsageSlice,
  OpenCodeUsageSlice
} from './slices/usage-provider-slices'
import type { BrowserSlice } from './slices/browser'
import type { RateLimitSlice } from './slices/rate-limits'
import type { SshSlice } from './slices/ssh'
import type { RuntimeEnvironmentSshSlice } from './slices/runtime-environment-ssh'
import type { AgentStatusSlice } from './slices/agent-status'
import type { PaneForegroundAgentSlice } from './slices/pane-foreground-agent'
import type { AgentStallTimerSlice } from './slices/agent-stall-timer'
import type { DiffCommentsSlice } from './slices/diffComments'
import type { DetectedAgentsSlice } from './slices/detected-agents'
import type { RuntimeDetectedAgentsSlice } from './slices/runtime-detected-agents'
import type { WorktreeNavHistorySlice } from './slices/worktree-nav-history'
import type { DictationSlice } from './slices/dictation'
import type { WorkspaceCleanupSlice } from './slices/workspace-cleanup'
import type { WorkspaceCleanupBrowseSlice } from './slices/workspace-cleanup-browse'
import type { RuntimeStatusSlice } from './slices/runtime-status'
import type { PullRequestGenerationSlice } from './slices/pull-request-generation'
import type { CommitMessageGenerationSlice } from './slices/commit-message-generation'
import type { PinnedTabCloseConfirmSlice } from './slices/pinned-tab-close-confirm'
import type { RecentlyClosedTabsSlice } from './slices/recently-closed-tabs'
import type { OrcaProfilesSlice } from './slices/orca-profiles'
import type { NewIssueDraftSlice } from './slices/new-issue-draft'
import type { ClaudeAccountRosterSlice } from './slices/claude-account-roster'
import type { TaskCreationDraftsSlice } from './slices/task-creation-drafts'
import type { RemoteServerUpdatesSlice } from './slices/remote-server-updates'
import type { TerminalQuickCommandHostsSlice } from './slices/terminal-quick-command-hosts'
import type { PortedChatStoreFieldsSlice } from './slices/ported-chat-store-fields'
import type { PortedUpstreamStoreFieldsSlice } from './slices/ported-upstream-store-fields'
import type { StructuredChatCompanionWritesSlice } from './slices/agent-status/structured-sessions/structured-chat-companion-writes'
import type { StructuredChatSleptAtSlice } from './slices/agent-status/structured-sessions/structured-chat-slept-at'
import type { StructuredSessionLaunchDirectorySlice } from './slices/agent-status/structured-sessions/structured-session-launch-directories'
import type { TeammateViewSlice } from './slices/teammate-view/teammate-view-slice'
import type { AgentCliUpdatesSlice } from './slices/runtime-host-updates/agent-cli-updates'
import type { EphemeralVmLifecycleSlice } from './slices/ephemeral-vm/ephemeral-vm-lifecycle'

export type AppState = RepoSlice &
  SparsePresetsSlice &
  WorktreeSlice &
  TerminalSlice &
  TabsSlice &
  UISlice &
  SettingsSlice &
  KeybindingsSlice &
  GitHubSlice &
  HostedReviewSlice &
  LinearSlice &
  PlaneSlice &
  PreflightSlice &
  JiraSlice &
  EditorSlice &
  StatsSlice &
  MemorySlice &
  WorkspaceSpaceSlice &
  ClaudeUsageSlice &
  CodexUsageSlice &
  OpenCodeUsageSlice &
  BrowserSlice &
  RateLimitSlice &
  SshSlice &
  RuntimeEnvironmentSshSlice &
  AgentStatusSlice &
  PaneForegroundAgentSlice &
  AgentStallTimerSlice &
  DiffCommentsSlice &
  DetectedAgentsSlice &
  RuntimeDetectedAgentsSlice &
  WorktreeNavHistorySlice &
  DictationSlice &
  WorkspaceCleanupSlice &
  WorkspaceCleanupBrowseSlice &
  RuntimeStatusSlice &
  PullRequestGenerationSlice &
  CommitMessageGenerationSlice &
  PinnedTabCloseConfirmSlice &
  RecentlyClosedTabsSlice &
  OrcaProfilesSlice &
  NewIssueDraftSlice &
  ClaudeAccountRosterSlice &
  TaskCreationDraftsSlice &
  RemoteServerUpdatesSlice &
  TerminalQuickCommandHostsSlice &
  // ORCA-1718: what upstream's ported chat reads beyond our own slices.
  PortedChatStoreFieldsSlice &
  PortedUpstreamStoreFieldsSlice &
  StructuredChatCompanionWritesSlice &
  StructuredChatSleptAtSlice &
  StructuredSessionLaunchDirectorySlice &
  TeammateViewSlice &
  AgentCliUpdatesSlice &
  EphemeralVmLifecycleSlice
