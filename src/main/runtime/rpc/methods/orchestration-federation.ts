import { workerTabTitleOf } from '../../../../shared/orchestration-worker-tab-title'
import { closeFailedStartAgent } from './orchestration-failed-start-agent-close'
import { DISPATCH_INPUT_WRITTEN_UNPROVEN } from '../../../../shared/dispatch-delivery-proof'
import { describeAgentStartupBlocked } from '../../claude-startup-dialog-signal'
import type { TuiAgent } from '../../../../shared/tui-agent'
import { buildDispatchPreamble } from '../../orchestration/preamble'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import { defineMethod, type RpcMethod } from '../core'
import { assertOrchestrationWorktreeCreationSupported } from './orchestration-folder-worktree-placement'
import { awaitFederatedAgentReadiness } from './orchestration-federation-agent-readiness'
import {
  appendFederationSetupEffect,
  appendFederationTerminalEffects,
  type FederationEffect
} from './orchestration-federation-effects'
import { gameMemberStartOf, type WorkerSetupReceipt } from './orchestration-worker-topology'
import {
  monitorFederatedSetup,
  persistFederatedReadinessStage,
  persistFederatedSetupSpawnFailure,
  persistFederatedSetupWaitOutcome
} from './orchestration-federation-setup'
import { claimFederatedSetupSlot } from './orchestration-federation-setup-admission'
import { attachAccountOfParams, accountReceiptOf } from './orchestration-federation-global-login'
import { FederationAttachStartParams } from './orchestration-federation-start-schema'
import { failFederatedAttachmentWithReceipt } from './orchestration-federation-start-receipt'
import { holdSlotForSetup } from './orchestration-worker-setup-queue'
import { prepareFederationAttachmentWorkerStart } from './orchestration-worker-start-validation'
import { RUN_HOME_COORDINATOR_HANDLE } from '../../orchestration/settled-remote-member-mail'
import { retryRemoteSubmitInBackground } from '../../orchestration/dispatch-turn-acceptance'
import { reportMemberDeadHooks } from './orchestration-member-dead-hooks'

export const ORCHESTRATION_FEDERATION_ATTACH_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'orchestration.federationAttachStart',
    params: FederationAttachStartParams,
    handler: async (params, { runtime, orchestrationMutation }) => {
      if (!orchestrationMutation) {
        throw new OrchestrationError(
          'invalid_argument',
          'Federated worker attachment requires a durable retry request.'
        )
      }
      if (params.worktree === 'current' || params.worktree === 'new-child') {
        throw new OrchestrationError(
          'invalid_argument',
          'A remote worker requires an exact existing worktree or new-top-level.'
        )
      }
      const createsWorktree = params.worktree === 'new-top-level'
      const { agent, launch } = prepareFederationAttachmentWorkerStart({
        params,
        createsWorktree,
        runtime
      })
      if (createsWorktree) {
        await assertOrchestrationWorktreeCreationSupported({
          runtime,
          repoSelector: params.repo as string,
          existingPlacement: 'an exact existing folder workspace'
        })
      }
      const memberAccount = await attachAccountOfParams({ runtime, agent, params })
      const setupSlot = await claimFederatedSetupSlot({ runtime, params, createsWorktree })
      const gameMember = params.game ? gameMemberStartOf(params.mcpGrant) : {}

      const db = runtime.getOrchestrationDb()
      db.createRemoteDispatchAttachment({
        dispatchId: params.dispatchId,
        taskId: params.taskId,
        homePeerFingerprint: orchestrationMutation.callerFingerprint,
        protocolVersion: params.protocolVersion,
        runtimeEpoch: runtime.getRuntimeId(),
        ...(params.game && params.gameScene ? { gameScene: params.gameScene } : {}),
        ...(params.game && params.gameEffortPlan ? { gameEffortPlan: params.gameEffortPlan } : {}),
        mutationReceipt: orchestrationMutation
      })
      const effects: FederationEffect[] = []
      let failedStage = createsWorktree ? 'worktree_create' : 'worktree_resolve'
      let worktree
      let terminalHandle = params.terminal
      const setupSource = createsWorktree
        ? (params.setupSource ?? (params.setup ? 'explicit_request' : 'orchestration_default'))
        : 'existing_worktree'
      let setup: WorkerSetupReceipt = {
        requested: createsWorktree ? (params.setup ?? 'run') : 'not_applicable',
        effective: createsWorktree ? (params.setup ?? 'run') : 'not_applicable',
        source: setupSource,
        hookFound: false,
        startupPolicy: 'start-immediately',
        state: createsWorktree ? 'not_configured' : 'not_applicable'
      }
      try {
        if (createsWorktree) {
          db.recordRemoteAttachmentStage({
            dispatchId: params.dispatchId,
            stage: 'worktree_creating'
          })
          const setupDecision = params.setup ?? 'run'
          const created = await runtime.createManagedWorktree({
            repoSelector: params.repo as string,
            name: params.name as string,
            baseBranch: params.baseBranch,
            displayName: params.displayName,
            comment: params.comment,
            // setupDecision runs setup without the legacy runHooks activation side effect.
            runHooks: false,
            setupDecision,
            awaitTerminalProvisioning: true,
            observeSetupCompletion: true,
            createdWithAgent: agent as TuiAgent,
            startupAgent: agent as TuiAgent,
            ...gameMember,
            ...memberAccount?.pin,
            ...(launch.preferences ? { startupLaunchPreferences: launch.preferences } : {}),
            activate: false,
            lineage: { noParent: true }
          })
          worktree = created.worktree
          terminalHandle = created.startupTerminal?.handle
          effects.push({
            kind: 'worktree',
            action: 'created_top_level',
            id: created.worktree.id
          })
          setup = {
            requested: setupDecision,
            effective: setupDecision,
            source: setupSource,
            hookFound: created.setupReceipt?.hookFound ?? false,
            startupPolicy: created.setupReceipt?.startupPolicy ?? 'start-immediately',
            state: created.setupReceipt?.state ?? 'not_configured'
          }
          if (!terminalHandle) {
            throw new Error(
              created.warning ?? 'Agent-first worktree creation returned no terminal.'
            )
          }
          const listed = await runtime.listTerminals(`id:${created.worktree.id}`, undefined, {
            includeVisualLayouts: false
          })
          appendFederationTerminalEffects(
            effects,
            listed.terminals,
            terminalHandle,
            created.setupReceipt?.terminalHandle
          )
          appendFederationSetupEffect(effects, setup)
          if (setupSlot) {
            holdSlotForSetup(runtime, setupSlot, setup, effects)
          }
        } else {
          worktree = await runtime.showManagedTerminalWorkspace(params.worktree).catch(() => {
            throw new OrchestrationError(
              'worktree_not_found_on_server',
              `Worktree ${params.worktree} was not found on the selected worker server.`
            )
          })
          effects.push(
            { kind: 'worktree', action: 'reused', id: worktree.id },
            { kind: 'setup', action: 'not_applicable', state: 'not_applicable' }
          )
          if (terminalHandle) {
            const terminal = await runtime.showTerminal(terminalHandle)
            if (terminal.worktreeId !== worktree.id) {
              throw new OrchestrationError(
                'terminal_worktree_mismatch',
                `Terminal ${terminalHandle} does not belong to worktree ${worktree.id}.`
              )
            }
            if (!(await runtime.isTerminalRunningAgent(terminalHandle))) {
              throw new OrchestrationError(
                'agent_unconfigured',
                `Terminal ${terminalHandle} is not running a recognized agent.`
              )
            }
            effects.push({
              kind: 'terminal',
              role: 'agent',
              action: 'reused',
              id: terminalHandle
            })
          } else {
            failedStage = 'terminal_create'
            const terminal = await runtime.createTerminal(`id:${worktree.id}`, {
              // Why: agent ids are not shell commands (`cursor` is the desktop app,
              // its CLI is `cursor-agent`); resolve through the TUI agent config.
              startupAgent: agent as TuiAgent,
              ...gameMember,
              ...memberAccount?.pin,
              ...(launch.preferences ? { launchPreferences: launch.preferences } : {}),
              // Why no host: this side cannot name itself as the lead's Orca knows it.
              title: workerTabTitleOf({ displayName: params.displayName, taskId: params.taskId }),
              presentation: 'background'
            })
            terminalHandle = terminal.handle
            effects.push({
              kind: 'terminal',
              role: 'agent',
              action: 'created',
              id: terminal.handle
            })
          }
        }
        if (!worktree || !terminalHandle) {
          throw new Error('Federated worker topology did not resolve.')
        }
        const setupStage = {
          db,
          dispatchId: params.dispatchId,
          worktreeId: worktree.id,
          terminalHandle,
          setup,
          effects
        }
        if (persistFederatedSetupSpawnFailure(setupStage)) {
          failedStage = 'setup_start'
          throw new Error('Setup terminal failed to start before the gated agent launch.')
        }
        persistFederatedReadinessStage(setupStage)
        failedStage = 'agent_readiness'
        const { wait, composerReadyProven } = await awaitFederatedAgentReadiness({
          runtime,
          terminalHandle,
          budgetMs: params.timeoutMs ?? 60_000
        })
        persistFederatedSetupWaitOutcome({ ...setupStage, wait })
        if (!wait.satisfied) {
          if (setup.state === 'failed') {
            failedStage = 'setup_wait'
          }
          throw new Error(
            wait.blockedReason
              ? describeAgentStartupBlocked(wait.blockedReason)
              : `Agent did not become ready (${wait.status}).`
          )
        }
        await reportMemberDeadHooks({ runtime, params, agent, terminalHandle, effects })
        const paneKey = runtime.getTerminalPaneKey(terminalHandle)
        const processIncarnation = runtime.getTerminalProcessIncarnation(terminalHandle)
        if (!paneKey || !processIncarnation) {
          throw new Error('stable_pane_required')
        }
        const capability = db.prepareRemoteAttachmentAuthority({
          dispatchId: params.dispatchId,
          paneKey,
          processIncarnation,
          worktreeId: worktree.id,
          terminalHandle,
          setupState: setup.state,
          effects
        })
        failedStage = 'dispatch_input'
        const sent = await runtime.sendTerminalAgentPromptObservingTurn(
          terminalHandle,
          buildDispatchPreamble({
            taskId: params.taskId,
            dispatchId: params.dispatchId,
            taskSpec: params.taskSpec,
            coordinatorHandle: RUN_HOME_COORDINATOR_HANDLE,
            workerHandle: terminalHandle,
            dispatchCapability: capability,
            devMode: params.devMode,
            cliCommand: runtime.getTerminalOrchestrationCliCommand(terminalHandle)
          })
        )
        effects.push({
          kind: 'dispatch_input',
          role: 'agent',
          id: terminalHandle,
          state: composerReadyProven ? 'accepted' : DISPATCH_INPUT_WRITTEN_UNPROVEN
        })
        const attachment = db.markRemoteAttachmentReady(params.dispatchId, effects)
        void retryRemoteSubmitInBackground(db, params.dispatchId, sent)
        monitorFederatedSetup({ ...setupStage, runtime })
        return {
          dispatchId: params.dispatchId,
          state: attachment.state,
          stage: attachment.stage,
          runtimeEpoch: runtime.getRuntimeId(),
          worktreeId: worktree.id,
          terminalHandle,
          setup,
          launch: launch.receipt,
          ...accountReceiptOf(memberAccount),
          effects,
          residualResources: []
        }
      } catch (error) {
        if (setupSlot && !setupSlot.watching) {
          setupSlot.release()
        }
        return failFederatedAttachmentWithReceipt({
          closedAgent: await closeFailedStartAgent(runtime, effects, failedStage),
          db,
          dispatchId: params.dispatchId,
          runtimeEpoch: runtime.getRuntimeId(),
          failedStage,
          error,
          setup,
          launch: launch.receipt
        })
      }
    }
  })
]
