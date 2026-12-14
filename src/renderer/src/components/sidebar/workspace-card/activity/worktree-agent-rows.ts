// ORCA-1718 stand-in: upstream's explicit-row builder, with its unported sibling helpers inlined.
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { agentChildRowName } from '@/components/agent/status/agent-child-row-text'
import { orchestrationContextsEqual } from '@/store/slices/agent-status/orchestration/agent-status-orchestration-context'
import {
  isAgentStatusFresh,
  AGENT_STATUS_STALE_AFTER_MS
} from '../../../../../../shared/agent-status/contracts/agent-status-freshness'
import type {
  AgentStatusEntry,
  AgentStatusOrchestrationContext,
  AgentType
} from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import {
  resolveAgentRowState,
  type AgentRowState
} from '../../../../../../shared/agent-status/presentation/agent-row-decay-state'
import {
  agentChildRowContextForParent,
  buildAgentChildRowModels,
  buildLegacyAgentChildRowModels,
  flattenAgentChildRowModels,
  type AgentChildRowModel
} from '../../../../../../shared/agent-status/presentation/agent-child-row-model'
import {
  agentChildRunStateFor,
  type AgentChildDisplayState
} from '../../../../../../shared/agent-status/child-work/agent-status-child-work-display'
import {
  normalizeCompatibleAgentTitleForOwner,
  resolveCompatibleAgentTypeForOwner,
  type CompatibleAgentOwnerOptions
} from '../../../../../../shared/agent-status/title/agent-title-owner'
import { agentEntrySessionStartedAt as effectiveWorktreeAgentRowStartedAt } from '../../../../../../shared/agent-session/lifecycle/resume/agent-session-start-time'
import { titleShowsNoAgent } from '../../../../../../shared/agent-status/process/shell-process-detection'
import { resolveExplicitTerminalTitleAgentType } from '../../../../../../shared/agent-status/title/terminal-title-agent-type'
import { getAgentLabel } from '../../../../../../shared/agent-status/title/agent-title-identity'
import type { PaneForegroundAgentEntry } from '@/store/slices/agent-status/pane-authority/pane-foreground-agent'

// Title-derived identity lives here so worktree-title-derived-agent-rows stays under the line cap.
export const TITLE_AGENT_LABEL_TO_TYPE: Record<string, AgentType> = {
  'Claude Code': 'claude',
  OpenClaude: 'openclaude',
  Codex: 'codex',
  'Gemini CLI': 'gemini',
  'GitHub Copilot': 'copilot',
  Grok: 'grok',
  Devin: 'devin',
  Jcode: 'jcode',
  Antigravity: 'antigravity',
  OpenCode: 'opencode',
  'MiniMax Code': 'minimax-code',
  Aider: 'aider',
  Cursor: 'cursor',
  Droid: 'droid',
  Hermes: 'hermes',
  'DeepSeek Build': 'dsb',
  'DeepSeek Harness': 'dsh',
  Pi: 'pi',
  OMP: 'omp'
}

/** The pane's foreground-process read as the tracker publishes it; routing fields are omitted. */
export type TitleDerivedPaneForeground = Pick<
  PaneForegroundAgentEntry,
  'agent' | 'agentEvidence' | 'shellForeground'
>

export function resolveTitleDerivedAgentType(
  title: string,
  _label: string,
  _ownerAgentType?: AgentType | null
): AgentType | null {
  const admittedAgent = resolveExplicitTerminalTitleAgentType(title)
  return admittedAgent
    ? (Object.values(TITLE_AGENT_LABEL_TO_TYPE).find((agent) => agent === admittedAgent) ??
        'unknown')
    : null
}

/** Prefer live process evidence, then title identity, then an active launch fallback; shell/default exit titles retire process evidence. */
export function resolveTitleDerivedPaneAgent(args: {
  title: string
  defaultTitle?: string
  titleShowsActivity: boolean
  titleAgentType: AgentType | null
  launchAgentType: AgentType | null
  foreground: TitleDerivedPaneForeground | undefined
}): AgentType | null {
  // Codex clears its title on exit (OSC 0 with no text), so an empty or shell title retires the process read.
  const retired = args.title.trim().length === 0 || titleShowsNoAgent(args.title, args.defaultTitle)
  const processAgent =
    args.foreground?.agentEvidence !== 'process-read' || retired ? null : args.foreground.agent
  // OMP's nested pi process must not take an OMP-launched pane from its owner.
  const ownedProcessAgent = processAgent
    ? (resolveCompatibleAgentTypeForOwner(processAgent, args.launchAgentType) ?? processAgent)
    : null
  return (
    ownedProcessAgent ??
    args.titleAgentType ??
    (args.titleShowsActivity ? args.launchAgentType : null)
  )
}

/** Normalize title agent identity to a compatible authoritative owner when supplied. */
export function resolveAgentTypeFromTerminalTitle(
  title: string | null | undefined,
  ownerAgentType?: AgentType | null,
  options?: CompatibleAgentOwnerOptions
): AgentType | null {
  if (!title) {
    return null
  }
  const normalizedTitle = normalizeCompatibleAgentTitleForOwner(title, ownerAgentType, options)
  const label = getAgentLabel(normalizedTitle)
  return label
    ? (resolveCompatibleAgentTypeForOwner(
        resolveTitleDerivedAgentType(normalizedTitle, label, ownerAgentType),
        ownerAgentType,
        options
      ) ?? null)
    : null
}

function entryWithRuntimeOrchestration(
  entry: AgentStatusEntry,
  runtimeAgentOrchestrationByPaneKey: Record<string, AgentStatusOrchestrationContext> | undefined
): AgentStatusEntry {
  const runtimeOrchestration = runtimeAgentOrchestrationByPaneKey?.[entry.paneKey]
  const sameDispatch =
    entry.orchestration &&
    runtimeOrchestration &&
    entry.orchestration.taskId === runtimeOrchestration.taskId &&
    entry.orchestration.dispatchId === runtimeOrchestration.dispatchId
  if (entry.orchestration && runtimeOrchestration && !sameDispatch) {
    return entry
  }
  const orchestration =
    sameDispatch && entry.orchestration && runtimeOrchestration
      ? { ...entry.orchestration, ...runtimeOrchestration }
      : (runtimeOrchestration ?? entry.orchestration)
  if (!orchestration || orchestration === entry.orchestration) {
    return entry
  }
  if (entry.orchestration && orchestrationContextsEqual(entry.orchestration, orchestration)) {
    return entry
  }
  // Reuse metadata only within the same dispatch so recycled terminals cannot inherit stale parents.
  return { ...entry, orchestration }
}

/** Prefer launch ownership and normalize compatible agent kinds. */
function resolveRowAgentType(entry: AgentStatusEntry, tab?: TerminalTab | null): AgentType {
  const launchOwner = { ownerIsLaunch: Boolean(tab?.launchAgent) }
  const entryAgentType = resolveCompatibleAgentTypeForOwner(
    entry.agentType,
    tab?.launchAgent,
    launchOwner
  )
  if (entryAgentType && entryAgentType !== 'unknown') {
    return entryAgentType
  }
  return (
    resolveAgentTypeFromTerminalTitle(
      entry.terminalTitle ?? tab?.title,
      tab?.launchAgent,
      launchOwner
    ) ??
    tab?.launchAgent ??
    entryAgentType ??
    'unknown'
  )
}

function ownsLiveWork(row: AgentChildRowModel): boolean {
  return row.owned.some((owned) => !owned.settled || ownsLiveWork(owned))
}

/** NUL prevents collision with real pane keys; synthetic keys are never parsed for activation, which uses the parent pane. */
function subagentRowKey(parentPaneKey: string, subagentId: string): string {
  return `${parentPaneKey}\u0000subagent:${subagentId}`
}

function agentRowStateFor(displayState: AgentChildDisplayState): AgentRowState {
  const runState = agentChildRunStateFor(displayState)
  // A CLI row carries monitoring as `working` plus its `workingMode`.
  return runState === 'monitoring' ? 'working' : runState
}

function childDashboardRow(
  row: AgentChildRowModel,
  parentEntry: AgentStatusEntry,
  tab: TerminalTab
): DashboardAgentRow {
  const state = agentRowStateFor(row.displayState)
  const startedAt = row.firstObservedAt > 0 ? row.firstObservedAt : parentEntry.stateStartedAt
  const paneKey = subagentRowKey(parentEntry.paneKey, row.id)
  const detail = row.detail
  const entry: AgentStatusEntry = {
    state: state === 'idle' || state === 'unverifiable' ? 'done' : state,
    ...(row.displayState === 'monitoring' ? { workingMode: 'monitoring' as const } : {}),
    // An unnamed child still needs its id tail, so it reads as the compact row does.
    prompt: row.name || row.idSuffix ? agentChildRowName(row) : '',
    updatedAt: parentEntry.updatedAt,
    ...(row.observedAt !== undefined ? { evidenceObservedAt: row.observedAt } : {}),
    stateStartedAt: startedAt,
    agentType: row.agentType,
    model: row.model,
    ...(detail?.kind === 'operation'
      ? {
          toolName: detail.toolName,
          ...(detail.input !== undefined ? { toolInput: detail.input } : {})
        }
      : {}),
    ...(detail?.kind === 'message' ? { lastAssistantMessage: detail.text } : {}),
    paneKey,
    worktreeId: parentEntry.worktreeId,
    tabId: parentEntry.tabId,
    stateHistory: [],
    orchestration: {
      taskId: `subagent:${row.id}`,
      dispatchId: `subagent:${row.id}`,
      displayName: row.name || row.idSuffix ? agentChildRowName(row) : undefined,
      parentPaneKey: parentEntry.paneKey
    }
  }
  return {
    paneKey,
    entry,
    tab,
    agentType: row.agentType ?? 'unknown',
    rowSource: 'subagent',
    state,
    activationPaneKey: parentEntry.paneKey,
    startedAt,
    childRow: row
  }
}

/** Child rows reuse and activate the parent pane; prefer host child views and retain legacy snapshot support. */
function buildSubagentChildRows(args: {
  parentEntry: AgentStatusEntry
  tab: TerminalTab
  parentIsFresh: boolean
}): DashboardAgentRow[] {
  const { parentEntry } = args
  const context = agentChildRowContextForParent(parentEntry, args.parentIsFresh)
  const models =
    parentEntry.children !== undefined
      ? buildAgentChildRowModels(parentEntry.children, context)
      : buildLegacyAgentChildRowModels(parentEntry.subagents ?? [], context)
  // The sidebar shows running agents, including settled owners of live work.
  return flattenAgentChildRowModels(models)
    .filter((row) => row.kind === 'agent' && (!row.settled || ownsLiveWork(row)))
    .map((row) => childDashboardRow(row, parentEntry, args.tab))
}

export function buildExplicitWorktreeAgentRows(
  entry: AgentStatusEntry,
  tab: TerminalTab,
  now: number,
  hasLivePty: boolean,
  orchestration?: Record<string, AgentStatusOrchestrationContext>
): DashboardAgentRow[] {
  const rowEntry = entryWithRuntimeOrchestration(entry, orchestration)
  return [
    {
      paneKey: rowEntry.paneKey,
      entry: rowEntry,
      tab,
      agentType: resolveRowAgentType(rowEntry, tab),
      rowSource: 'live',
      state: resolveAgentRowState(rowEntry, now, hasLivePty),
      startedAt: effectiveWorktreeAgentRowStartedAt(rowEntry)
    },
    ...buildSubagentChildRows({
      parentEntry: rowEntry,
      tab,
      parentIsFresh: isAgentStatusFresh(rowEntry, now, AGENT_STATUS_STALE_AFTER_MS)
    })
  ]
}
