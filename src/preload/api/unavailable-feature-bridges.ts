import type { SkillsApi } from './agent-skill-api'
import type { PluginsApi } from './plugin-host-api'
import type { SharedBotHostsApi } from './shared-bot-hosts-api'
import type { WslDriveProjectApi } from './wsl/wsl-drive-project-bridge'
import type { WslMoveApi } from './wsl/wsl-move-bridge'

// Upstream v1.4.304 features outside this build that its copied renderer code reaches: each answers
// what upstream answers while the feature is off, so the copied UI hides its controls (ORCA-1718).

function unavailable(feature: string): Promise<never> {
  return Promise.reject(new Error(`${feature} is not available in this build.`))
}

const noUnsubscribe = (): (() => void) => () => {}

/** Upstream's closed WSL move gate: no move runs and none can start. */
export const wslMoveUnavailable = {
  preview: () => unavailable('Moving a WSL distro'),
  start: () => unavailable('Moving a WSL distro'),
  listUnfinished: async () => [],
  isRunning: async () => false,
  cancel: async () => false,
  onProgress: noUnsubscribe,
  listPendingRendererRewrites: async () => [],
  recordStoreRewritten: () => unavailable('Moving a WSL distro'),
  repairWindowsGitWorktrees: () => unavailable('Moving a WSL distro'),
  distroRegistrations: async () => null,
  listOrchestrator: async () => [],
  orchestratorUserAction: async () => null,
  orchestratorProjectOpened: async () => {},
  onOrchestratorStatus: noUnsubscribe,
  onOrchestratorSleptPanesRequest: noUnsubscribe,
  answerOrchestratorSleptPanes: async () => {}
} satisfies WslMoveApi

export const wslDriveProjectUnavailable = {
  preview: () => unavailable('Converting a WSL project'),
  convert: () => unavailable('Converting a WSL project'),
  repairWorktrees: () => unavailable('Converting a WSL project'),
  alignLineEndings: () => unavailable('Converting a WSL project'),
  mappedDrives: async (letters) => letters.map((letter) => ({ letter, share: null })),
  // No project is ever converted here, so no retired notice is queued to drop.
  ackRetiredNotices: async () => {}
} satisfies WslDriveProjectApi

/** Shared bots pair through Orca Cloud, which this build does not reach: nothing is shared. */
export const sharedBotHostsUnavailable = {
  list: async () => ({ hosts: [], sharing: false }),
  onChanged: noUnsubscribe,
  sendAgain: async () => false,
  accept: async () => false,
  decline: async () => false
} satisfies SharedBotHostsApi

export const pluginAutoUpdatesUnavailable = {
  getAutoUpdateState: async () => ({ updated: {}, needsReview: {} }),
  takeUpdateReviewNotices: async () => [],
  onAutoUpdateChanged: noUnsubscribe,
  loadIconTheme: async () => null,
  // Plugins here contribute language packs, commands and VM recipes only.
  listThemes: async () => [],
  listTerminalThemes: async () => [],
  listIconThemes: async () => [],
  listSyntaxes: async () => [],
  loadSyntax: async () => null,
  suggestForFileType: async () => null,
  getInstallCounts: async () => ({}),
  onInstallCountsChanged: noUnsubscribe
} satisfies Pick<
  PluginsApi,
  | 'getAutoUpdateState'
  | 'takeUpdateReviewNotices'
  | 'onAutoUpdateChanged'
  | 'loadIconTheme'
  | 'listThemes'
  | 'listTerminalThemes'
  | 'listIconThemes'
  | 'listSyntaxes'
  | 'loadSyntax'
  | 'suggestForFileType'
  | 'getInstallCounts'
  | 'onInstallCountsChanged'
>

export const skillDeletionUnavailable = {
  deleteSupported: async () => false,
  previewDelete: () => unavailable('Deleting a skill'),
  delete: () => unavailable('Deleting a skill')
} satisfies Pick<SkillsApi, 'deleteSupported' | 'previewDelete' | 'delete'>
