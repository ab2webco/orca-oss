import type { WorkspaceKey } from '../folder-workspace-types'

export type WorktreeLineageOrigin = 'orchestration' | 'cli' | 'manual'
export type WorktreeLineageCaptureConfidence = 'explicit' | 'inferred'
export type WorktreeLineageCaptureSource =
  | 'explicit-cli-flag'
  | 'env-workspace'
  | 'cwd-context'
  | 'terminal-context'
  | 'orchestration-context'
  | 'active-workspace'
  | 'manual-action'
  /** Upstream v1.4.304: a workspace moved under a bot's home. Our hosts never record it (ORCA-1718). */
  | 'bot-hand-over'

export type WorktreeLineageCapture = {
  source: WorktreeLineageCaptureSource
  confidence: WorktreeLineageCaptureConfidence
}

export type WorktreeLineage = {
  worktreeId: string
  worktreeInstanceId: string
  parentWorktreeId: string
  parentWorktreeInstanceId: string
  origin: WorktreeLineageOrigin
  capture: WorktreeLineageCapture
  orchestrationRunId?: string
  taskId?: string
  coordinatorHandle?: string
  createdByTerminalHandle?: string
  createdAt: number
}

export type WorkspaceLineage = {
  childWorkspaceKey: WorkspaceKey
  childInstanceId?: string | null
  parentWorkspaceKey: WorkspaceKey
  parentInstanceId?: string | null
  origin: WorktreeLineageOrigin
  capture: WorktreeLineageCapture
  taskId?: string
  orchestrationRunId?: string
  coordinatorHandle?: string
  createdByTerminalHandle?: string
  createdAt: number
}

export type WorktreeLineageWarningCode =
  | 'LINEAGE_PARENT_CONTEXT_MISSING'
  | 'LINEAGE_PARENT_CONTEXT_CONFLICT'
  | 'LINEAGE_PARENT_INSTANCE_STALE'

export type WorktreeLineageWarning = {
  code: WorktreeLineageWarningCode
  message: string
  details?: Record<string, unknown>
}

// Why: upstream v1.4.304 lineage shapes the copied chat code reads; our stores do not write them (ORCA-1718).
/** The parts of a workspace record a reader needs to place the child under its parent. */
export type WorkspaceLineageEdge = Pick<
  WorkspaceLineage,
  'parentWorkspaceKey' | 'parentInstanceId' | 'childInstanceId'
>

/** A parent saved in another Orca store; `instanceId` is identity, `workspaceKey` only a hint. */
export type CrossStoreParentRef = {
  /** The parent store's installationId (host-installation.json). */
  installationId: string
  workspaceKey: WorkspaceKey
  instanceId: string
  /** Set when the parent on its own store is a bot home or sits beneath one. */
  botOwned?: true
}

/** Owned by the child's store; maintenance acts on it only through the child. */
export type CrossStoreWorkspaceLineage = {
  childWorkspaceKey: WorkspaceKey
  childInstanceId: string
  parent: CrossStoreParentRef
  origin: WorktreeLineageOrigin
  capture: WorktreeLineageCapture
  taskId?: string
  orchestrationRunId?: string
  coordinatorHandle?: string
  createdByTerminalHandle?: string
  createdAt: number
}
