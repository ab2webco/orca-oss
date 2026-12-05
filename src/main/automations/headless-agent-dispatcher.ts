import { getAutomationAction } from '../../shared/automation-action'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  createHeadlessAutomationOutputSnapshotBuffer,
  type HeadlessAutomationDispatcher,
  type HeadlessAutomationDispatchLaunch
} from './headless-dispatch'
import {
  buildHeadlessAutomationAgentLaunchOptions,
  buildHeadlessAutomationWorktreeCreateArgs
} from './headless-workspace-create'

const TERMINAL_SNAPSHOT_LIMIT = 2_000

type HeadlessAgentRuntime = Pick<
  OrcaRuntimeService,
  | 'createManagedWorktree'
  | 'launchAgentTerminal'
  | 'showManagedWorktree'
  | 'waitForTerminal'
  | 'readTerminal'
>

type HeadlessCompletion = Awaited<NonNullable<HeadlessAutomationDispatchLaunch['completion']>>

/** `orca serve` runs an agent automation itself: it creates or reuses the workspace and starts the agent. */
export function createHeadlessAgentDispatcher(
  runtime: HeadlessAgentRuntime
): HeadlessAutomationDispatcher {
  return async ({ automation, run, target }) => {
    // Una fila command-only nunca llega aca: el servicio la corre en el
    // main sin workspace ni terminal. El guard lo deja dicho y tipado.
    const action = getAutomationAction(automation)
    if (action.kind !== 'agent') {
      throw new Error('A command-only automation does not need a headless workspace.')
    }
    let terminalHandle: string
    let terminalSessionId: string | null = null
    let terminalPaneKey: string | null = null
    let terminalPtyId: string | null = null
    let workspaceId: string
    let workspaceDisplayName: string | null = null
    let startupPromptDelivery: Promise<void> | undefined

    if (automation.workspaceMode === 'new_per_run') {
      const created = await runtime.createManagedWorktree({
        ...buildHeadlessAutomationWorktreeCreateArgs({ automation, run, repo: target.repo }),
        onStartupPromptDelivery: (delivery) => {
          startupPromptDelivery = delivery
        }
      })
      terminalHandle = created.startupTerminal?.handle ?? ''
      terminalSessionId = created.startupTerminal?.tabId ?? null
      terminalPaneKey = created.startupTerminal?.paneKey ?? null
      terminalPtyId = created.startupTerminal?.ptyId ?? null
      workspaceId = created.worktree.id
      workspaceDisplayName = created.worktree.displayName ?? null
      if (!terminalHandle) {
        throw new Error(
          created.warning || 'Automation workspace was created, but no agent terminal started.'
        )
      }
    } else {
      if (!automation.workspaceId) {
        throw new Error('The target workspace is no longer available.')
      }
      const terminal = await runtime.launchAgentTerminal(
        `id:${automation.workspaceId}`,
        buildHeadlessAutomationAgentLaunchOptions(automation, run, action)
      )
      terminalHandle = terminal.handle
      terminalSessionId = terminal.tabId ?? null
      terminalPaneKey = terminal.paneKey ?? null
      terminalPtyId = terminal.ptyId ?? null
      workspaceId = terminal.worktreeId
      const worktree = await runtime.showManagedWorktree(`id:${workspaceId}`)
      workspaceDisplayName = worktree.displayName ?? null
    }

    return {
      workspaceId,
      workspaceDisplayName,
      terminalSessionId,
      terminalPaneKey,
      terminalPtyId,
      completion: awaitAgentCompletion(runtime, terminalHandle, startupPromptDelivery)
    }
  }
}

async function awaitAgentCompletion(
  runtime: HeadlessAgentRuntime,
  terminalHandle: string,
  startupPromptDelivery: Promise<void> | undefined
): Promise<HeadlessCompletion> {
  let deliveryError: string | null = null
  try {
    // Why first: an idle Claude whose prompt never landed satisfies tui-idle at once (ORCA-1587).
    await startupPromptDelivery
  } catch (error) {
    deliveryError = error instanceof Error ? error.message : String(error)
  }
  const wait = deliveryError
    ? null
    : await runtime.waitForTerminal(terminalHandle, { condition: 'tui-idle' })
  const read = await runtime.readTerminal(terminalHandle, { limit: TERMINAL_SNAPSHOT_LIMIT })
  const snapshotBuffer = createHeadlessAutomationOutputSnapshotBuffer()
  snapshotBuffer.append(read.tail.join('\n'))
  const outputSnapshot = snapshotBuffer.snapshot()
  if (deliveryError) {
    return { status: 'dispatch_failed', outputSnapshot, error: deliveryError }
  }
  if (wait?.satisfied) {
    return { status: 'completed', outputSnapshot, error: null }
  }
  return {
    status: 'dispatch_failed',
    outputSnapshot,
    error: wait?.blockedReason
      ? `Automation agent is blocked: ${wait.blockedReason}.`
      : 'Automation agent did not report completion.'
  }
}
