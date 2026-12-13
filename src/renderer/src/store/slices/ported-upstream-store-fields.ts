// ORCA-1718: more store fields upstream v1.4.304's copied code reads that our slices do not hold.
// Each starts empty or off, so that code sees "none" for upstream features our build lacks.
import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { AgentStatusOrchestrationContext } from '../../../../shared/agent-status-types'
import type { ExecutionHostId } from '../../../../shared/execution-host'
import type { WorkspaceDocHistoryEntry } from '../../../../shared/workspace-session/workspace-doc-history'
import type { ClosedTerminalTabTombstonesByTabId } from '../../../../shared/workspace-layout/terminal-surfaces/closed-terminal-tab-tombstones'
import type { AutomationsPageLocation } from './ui/automations-page-location'
import type { EditorBufferRecords } from './editor/buffers/editor-buffer-record'
import type { EditorBufferDetachments } from './editor/buffers/editor-buffer-views'
import type { HostSessionSlices } from '@/lib/workspace/persistence/workspace-session-host-split'
import type { ClientHostedBrowserCloseIntentsByEnvironment } from '@/runtime/browser/closing/client-hosted-browser-close-intents'
import type { PairedTerminalTabCloseIntentsByEnvironment } from '@/runtime/web-session-tabs-sync/closing/paired-terminal-tab-close-intents'

export type PortedUpstreamStoreFieldsSlice = {
  activityBarOrder: string[]
  activityBarBotOrder: string[]
  activityBarHidden: string[]
  activityClearedAtByPaneKey: Record<string, number>
  aiVaultSearchFocusRequested: boolean
  automationsPageLocationRequest: AutomationsPageLocation | null
  automationsPageFocusTitleOnOpen: boolean
  clientHostedBrowserCloseIntentsByEnvironment: ClientHostedBrowserCloseIntentsByEnvironment
  clearClientHostedBrowserCloseIntents: (
    environmentId: string,
    intentKeys: readonly string[]
  ) => void
  clearHostWorkspaceStatuses: (environmentIds: readonly string[]) => void
  pairedTerminalTabCloseIntentsByEnvironment: PairedTerminalTabCloseIntentsByEnvironment
  clearPairedTerminalTabCloseIntents: (environmentId: string, intentKeys: readonly string[]) => void
  closedTerminalTabTombstonesByTabId: ClosedTerminalTabTombstonesByTabId
  contestedHostWorkspaceSessions?: HostSessionSlices
  contestedPrimaryHostBySessionKey?: Record<string, ExecutionHostId>
  hydratedRuntimeSessionHostIds?: ExecutionHostId[]
  editorBuffers: EditorBufferRecords
  editorBufferDetached: EditorBufferDetachments
  editorBufferIdOf: Record<string, string>
  editorBufferViews: Record<string, readonly string[]>
  floatingWorkspacePanelOpen: boolean
  floatingWorkspaceEnabledForWindow: boolean
  notificationsMutedByWorktree: Record<string, boolean>
  remoteAgentOrchestrationByHost: Record<string, Record<string, AgentStatusOrchestrationContext>>
  runtimePaneTitleAuthoritativeRevisionByTabId: Record<string, Record<number, number>>
  workspaceDocHistory?: readonly WorkspaceDocHistoryEntry[]
}

export const createPortedUpstreamStoreFieldsSlice: StateCreator<
  AppState,
  [],
  [],
  PortedUpstreamStoreFieldsSlice
> = () => ({
  activityBarOrder: [],
  activityBarBotOrder: [],
  activityBarHidden: [],
  activityClearedAtByPaneKey: {},
  aiVaultSearchFocusRequested: false,
  automationsPageLocationRequest: null,
  automationsPageFocusTitleOnOpen: false,
  clientHostedBrowserCloseIntentsByEnvironment: {},
  clearClientHostedBrowserCloseIntents: () => {},
  clearHostWorkspaceStatuses: () => {},
  pairedTerminalTabCloseIntentsByEnvironment: {},
  clearPairedTerminalTabCloseIntents: () => {},
  closedTerminalTabTombstonesByTabId: {},
  editorBuffers: {},
  editorBufferDetached: {},
  editorBufferIdOf: {},
  editorBufferViews: {},
  floatingWorkspacePanelOpen: false,
  floatingWorkspaceEnabledForWindow: false,
  notificationsMutedByWorktree: {},
  remoteAgentOrchestrationByHost: {},
  runtimePaneTitleAuthoritativeRevisionByTabId: {}
})
