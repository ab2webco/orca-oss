// ORCA-1718: store fields upstream v1.4.304's chat reads that our own slices do not hold. Each starts
// empty, or reads our matching state, so the ported chat sees "none" for features our build lacks.
import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { AgentSenderPublication } from '../../../../shared/orchestration/mailbox/agent-sender-associations'
import type { AgentPaneConversationIdentity } from './agent-status/conversation/agent-pane-conversation'
import type { AutomationListBotFilter } from './ui/automations-page-location'
import {
  NO_ACTIVITY_STAMPS,
  type ActivityStamps
} from './worktrees/session/workspace-activity-stamps'
import type { StrandedEditorDrafts } from '@/lib/workspace/persistence/stranded-editor-drafts'
import type { WslHostStatus } from '../../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import type { WslMovedProject } from '../../../../shared/wsl-move/wsl-moved-project'
import type { ActiveRightSidebarTab } from '../../../../shared/ui-chrome/ui-chrome-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentAttentionUnreadWrite } from '@/attention/agent-attention-policy'

type InventoryOutcome = 'pending' | 'successful' | 'failed'

// Why: our agent catalog and upstream's name agents differently; keep the ones upstream knows.
function upstreamAgents(ids: readonly string[]): TuiAgent[] {
  return ids.flatMap((agent) => (isTuiAgent(agent) ? [agent] : []))
}

export type PortedChatStoreFieldsSlice = {
  agentSenderPublicationsByHost: Record<string, Record<string, AgentSenderPublication>>
  agentConversationsByPaneKey: Record<string, AgentPaneConversationIdentity>
  automationsPageBotFilterRequest: AutomationListBotFilter | null
  setAutomationsPageBotFilterRequest: (bot: AutomationListBotFilter | null) => void
  cancelPinnedTabCloseRequest: (request: { tabLabel: string; onConfirm: () => void }) => void
  crossStoreLineageByStoreKey: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  ownLineageInstallationId: string | undefined
  floatingWorkspacePath: string | null
  isLocalAgentInventoryRefused: (worktreeId?: string | null) => boolean
  readLocalAgentInventoryRefusal: (worktreeId?: string | null) => 'stopped' | 'unverifiable' | null
  localOnlyScrollbackByTabId: Record<string, Record<string, string>>
  markAgentAttentionUnread: (write: AgentAttentionUnreadWrite) => void
  markdownRichModeSizeOverride: Record<string, boolean>
  pendingPaneAccountRestarts: Record<string, true>
  readLocalAgentInventory: (worktreeId?: string | null) => {
    ids: TuiAgent[] | null
    state: InventoryOutcome
  }
  ensureAllDetectedAgents: (worktreeId?: string | null) => Promise<TuiAgent[]>
  ensureNativeDetectedAgents: () => Promise<TuiAgent[]>
  ensureDetectedAgentsForPicker: (worktreeId?: string | null) => Promise<TuiAgent[]>
  refreshAllDetectedAgents: (
    worktreeId?: string | null,
    options?: { wakeWslDistro?: boolean; userInitiated?: boolean }
  ) => Promise<TuiAgent[]>
  readRuntimeHostStatusSnapshots: () => Promise<void>
  remoteAgentInventoryOutcome: (key: string) => InventoryOutcome
  runtimeAgentInventoryOutcome: (key: string) => InventoryOutcome
  runtimeAgentDetectionNeedsServerUpdate: Record<string, boolean>
  retainHiddenWslMovedProjects: (projects: readonly WslMovedProject[]) => void
  rightSidebarEffectiveTab: ActiveRightSidebarTab | null
  sidebarBody: 'workspaces' | 'agents'
  setSidebarBody: (body: 'workspaces' | 'agents') => void
  splitLandingGroupIds: Record<string, string>
  sshTargetGenerations: Map<string, number>
  unrestoredPortForwardsByConnection: Record<string, never[]>
  strandedEditorDrafts: StrandedEditorDrafts
  terminalStartupRestorationReady: boolean
  unverifiedPtyLossTabIds: Record<string, true>
  worktreeActivityStamps: ActivityStamps
  folderActivityStamps: ActivityStamps
  wslHostStatuses: Readonly<Record<string, WslHostStatus>>
  wslHostServerFiles: 'unknown' | 'present' | 'missing'
  wslHostsAcceptNewWork: boolean
  wslHostsNewWorkPaused: boolean
  wslMovedProjects: readonly WslMovedProject[]
}

export const createPortedChatStoreFieldsSlice: StateCreator<
  AppState,
  [],
  [],
  PortedChatStoreFieldsSlice
> = (set, get) => ({
  agentSenderPublicationsByHost: {},
  agentConversationsByPaneKey: {},
  automationsPageBotFilterRequest: null,
  setAutomationsPageBotFilterRequest: (bot) => set({ automationsPageBotFilterRequest: bot }),
  // Why: our own pinned-tab prompt owns its requests; upstream's cancel has nothing to withdraw.
  cancelPinnedTabCloseRequest: () => {},
  crossStoreLineageByStoreKey: {},
  ownLineageInstallationId: undefined,
  floatingWorkspacePath: null,
  isLocalAgentInventoryRefused: () => false,
  // Why: our local detection never refuses a read, so no distro is ever stopped.
  readLocalAgentInventoryRefusal: () => null,
  localOnlyScrollbackByTabId: {},
  // Why: our workspace attention is driven by the agent status hooks, not by the chat's dispatch.
  markAgentAttentionUnread: () => {},
  markdownRichModeSizeOverride: {},
  pendingPaneAccountRestarts: {},
  readLocalAgentInventory: () => {
    const { detectedAgentIds, isDetectingAgents } = get()
    return {
      ids: detectedAgentIds ? upstreamAgents(detectedAgentIds) : null,
      state: detectedAgentIds !== null ? 'successful' : isDetectingAgents ? 'pending' : 'failed'
    }
  },
  // Why: our detection has one local inventory, so every upstream reader asks the same one.
  ensureAllDetectedAgents: async (worktreeId) =>
    upstreamAgents(await get().ensureDetectedAgents(worktreeId)),
  ensureNativeDetectedAgents: async () => upstreamAgents(await get().ensureDetectedAgents()),
  ensureDetectedAgentsForPicker: async (worktreeId) =>
    upstreamAgents(await get().ensureDetectedAgents(worktreeId)),
  refreshAllDetectedAgents: async (worktreeId) =>
    upstreamAgents(await get().refreshDetectedAgents(worktreeId)),
  readRuntimeHostStatusSnapshots: async () => {},
  remoteAgentInventoryOutcome: () => 'failed',
  runtimeAgentInventoryOutcome: () => 'failed',
  runtimeAgentDetectionNeedsServerUpdate: {},
  retainHiddenWslMovedProjects: () => {},
  rightSidebarEffectiveTab: null,
  sidebarBody: 'workspaces',
  setSidebarBody: (body) => set({ sidebarBody: body }),
  splitLandingGroupIds: {},
  sshTargetGenerations: new Map(),
  unrestoredPortForwardsByConnection: {},
  strandedEditorDrafts: {},
  terminalStartupRestorationReady: true,
  unverifiedPtyLossTabIds: {},
  worktreeActivityStamps: NO_ACTIVITY_STAMPS,
  folderActivityStamps: NO_ACTIVITY_STAMPS,
  wslHostStatuses: {},
  wslHostServerFiles: 'missing',
  wslHostsAcceptNewWork: false,
  wslHostsNewWorkPaused: false,
  wslMovedProjects: []
})
