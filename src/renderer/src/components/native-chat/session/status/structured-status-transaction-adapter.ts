import type {
  AgentProviderSessionUpdate as OwnProviderSessionUpdate,
  AgentStatusBatchTransaction as OwnTransaction,
  AgentStatusUpdate as OwnStatusUpdate
} from '@/store/slices/agent-status'
import type {
  AgentProviderSessionUpdate as UpstreamProviderSessionUpdate,
  AgentStatusBatchTransaction as UpstreamTransaction,
  AgentStatusBatchUpdate as UpstreamUpdate,
  AgentStatusUpdate as UpstreamStatusUpdate
} from '@/store/slices/agent-status/contracts/agent-status-contract'
import { isResumableTuiAgent } from '../../../../../../shared/agent-session-resume'

// Every upstream field is named below: a field upstream adds fails this file's typecheck until it is mapped or listed as unstored.

function toOwnStatusUpdate(update: UpstreamStatusUpdate): OwnStatusUpdate {
  const {
    state,
    workingMode,
    prompt,
    agentType,
    model,
    toolName,
    toolInput,
    interactivePrompt,
    lastAssistantMessage,
    interrupted,
    sessionBoundary,
    subagents,
    mainAgent,
    observation,
    // Our rows have no slot for these; the structured projection never sets them.
    modelSwitchCommand: _modelSwitchCommand,
    lastAssistantMessageIsToolOutput: _lastAssistantMessageIsToolOutput,
    turnCompletedAt: _turnCompletedAt,
    backgroundCommands: _backgroundCommands,
    claudeTaskWakeupPending: _claudeTaskWakeupPending,
    paneSleep: _paneSleep,
    subagentObservation: _subagentObservation,
    children: _children,
    orchestration: _orchestration,
    promptInteractionKey: _promptInteractionKey,
    restoredUnconfirmed: _restoredUnconfirmed,
    // Applied after commit through setAgentProgramStatus.
    programStatus: _programStatus,
    ...payloadRest
  } = update.payload
  payloadRest satisfies Record<string, never>
  const {
    updatedAt,
    stateStartedAt,
    allowOlderTimestamp,
    // Our rows date staleness and turns by updatedAt and stateStartedAt only.
    isReplay: _isReplay,
    evidenceObservedAt: _evidenceObservedAt,
    turnStartedAt: _turnStartedAt,
    turnEndedAt: _turnEndedAt,
    turnEndDisposition: _turnEndDisposition,
    ...timingRest
  } = update.timing ?? {}
  timingRest satisfies Record<string, never>
  const {
    providerSession,
    launchConfig,
    launchToken,
    structuredHostOwned,
    terminalResumeEligible,
    // Host authority and ownership stamps our single-host rows do not track.
    authorityRestartId: _authorityRestartId,
    orcaSessionId: _orcaSessionId,
    executionHost: _executionHost,
    paneOwner: _paneOwner,
    ...metadataRest
  } = update.metadata ?? {}
  metadataRest satisfies Record<string, never>
  return {
    kind: 'status',
    paneKey: update.paneKey,
    payload: {
      state,
      workingMode,
      prompt,
      agentType,
      model,
      toolName,
      toolInput,
      interactivePrompt,
      lastAssistantMessage,
      interrupted,
      sessionBoundary,
      subagents,
      mainAgent,
      observation
    },
    terminalTitle: update.terminalTitle,
    timing: { updatedAt, stateStartedAt, allowOlderTimestamp },
    routing: update.routing,
    metadata: {
      providerSession,
      ...(launchConfig ? { launchConfig } : {}),
      launchToken,
      structuredHostOwned,
      terminalResumeEligible
    }
  }
}

function toOwnProviderSessionUpdate(
  update: UpstreamProviderSessionUpdate
): OwnProviderSessionUpdate | null {
  // Upstream resumes agents we do not; a session for one of those has no record here.
  if (!isResumableTuiAgent(update.agent)) {
    return null
  }
  const { launchToken, launchConfig, ...metadataRest } = update.metadata ?? {}
  metadataRest satisfies Record<string, never>
  return {
    kind: 'providerSession',
    paneKey: update.paneKey,
    agent: update.agent,
    providerSession: update.providerSession,
    timing: update.timing,
    routing: update.routing,
    metadata: { launchToken, ...(launchConfig ? { launchConfig } : {}) }
  }
}

/** Upstream's structured projection writing through our store's agent-status batch. */
export function toUpstreamStatusTransaction(own: OwnTransaction): UpstreamTransaction {
  const setProgramStatus = (
    paneKey: string,
    programStatus: Parameters<ReturnType<OwnTransaction['getState']>['setAgentProgramStatus']>[1]
  ): void => {
    // A facet patch has no status effects, so it lands on the committed row.
    own.afterCommit(() => own.getState().setAgentProgramStatus(paneKey, programStatus))
  }
  return {
    getState: own.getState,
    afterCommit: own.afterCommit,
    apply: (update: UpstreamUpdate) => {
      if (update.kind === 'programStatus') {
        if (!own.getState().agentStatusByPaneKey.has(update.paneKey)) {
          return false
        }
        setProgramStatus(update.paneKey, update.programStatus)
        return true
      }
      if (update.kind === 'providerSession') {
        const mapped = toOwnProviderSessionUpdate(update)
        return mapped ? own.apply(mapped) : false
      }
      const applied = own.apply(toOwnStatusUpdate(update))
      if (applied && update.payload.programStatus !== undefined) {
        setProgramStatus(update.paneKey, update.payload.programStatus)
      }
      return applied
    }
  }
}
