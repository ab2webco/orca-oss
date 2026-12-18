import type { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import { assertOrchestrationWorktreeCreationSupported } from './orchestration-folder-worktree-placement'
import type { WorkerStartInput } from './orchestration-worker-start-schema'
import { prepareLocalWorkerStart } from './orchestration-worker-start-validation'

/** The coordinator's bound Run and the Task it starts; worker-start refuses anything else. */
export function requireWorkerStartTask(params: WorkerStartInput, runtime: OrcaRuntimeService) {
  const db = runtime.getOrchestrationDb()
  const coordinatorPane = runtime.getTerminalPaneKey(params.from)
  const run = coordinatorPane ? db.getCurrentRunForPane(coordinatorPane) : undefined
  if (!run || (params.run && params.run !== run.id)) {
    throw new OrchestrationError(
      'consumer_fenced',
      'worker-start requires the coordinator terminal currently bound to the Task Run.'
    )
  }
  const task = db.getTask(params.task)
  if (!task || task.run_id !== run.id) {
    throw new OrchestrationError(
      'task_not_found',
      `Task ${params.task} was not found in Run ${run.id}.`
    )
  }
  return { db, run, task }
}

/** A grant or permission narrows only a game member this start creates; a running terminal keeps what it has. */
export function assertWorkerStartNarrowsNewMember(params: WorkerStartInput): void {
  if (params.mcpGrant && params.terminal) {
    throw new OrchestrationError('invalid_argument', '--mcp cannot narrow a running terminal.')
  }
  if (params.memberPermission && (params.terminal || !params.game)) {
    throw new OrchestrationError(
      'invalid_argument',
      '--permission narrows only a game member Orca starts, not a running terminal.'
    )
  }
}

/** The agent and, for a new worktree, the coordinator's worktree it is created from. */
export async function resolveLocalWorkerTopology(
  params: WorkerStartInput,
  runtime: OrcaRuntimeService
) {
  const requestedWorktree = params.worktree ?? 'current'
  const createsWorktree = requestedWorktree === 'new-child' || requestedWorktree === 'new-top-level'
  const { agent, launch } = prepareLocalWorkerStart({ params, createsWorktree, runtime })

  const coordinatorTerminal = await runtime.showTerminal(params.from)
  const creationWorktree = createsWorktree
    ? await runtime.showManagedWorktree(`id:${coordinatorTerminal.worktreeId}`)
    : undefined
  if (creationWorktree) {
    await assertOrchestrationWorktreeCreationSupported({
      runtime,
      repoSelector: params.repo ?? creationWorktree.repoId,
      existingPlacement: 'current or an exact existing folder workspace'
    })
  }
  return {
    requestedWorktree,
    createsWorktree,
    agent,
    launch,
    creationWorktree,
    coordinatorWorktreeId: coordinatorTerminal.worktreeId
  }
}

/** The existing worktree a worker runs in, checking an explicit agent terminal belongs to it. */
export async function resolveExistingWorkerWorktree(
  params: WorkerStartInput,
  runtime: OrcaRuntimeService,
  topology: Awaited<ReturnType<typeof resolveLocalWorkerTopology>>
) {
  const resolvedWorktree = topology.creationWorktree
    ? undefined
    : topology.requestedWorktree === 'current'
      ? await runtime.showManagedTerminalWorkspace(`id:${topology.coordinatorWorktreeId}`)
      : await runtime.showManagedTerminalWorkspace(topology.requestedWorktree)
  if (params.terminal) {
    const explicitTerminal = await runtime.showTerminal(params.terminal)
    if (explicitTerminal.worktreeId !== resolvedWorktree?.id) {
      throw new OrchestrationError(
        'terminal_worktree_mismatch',
        `Terminal ${params.terminal} does not belong to worktree ${resolvedWorktree?.id}.`
      )
    }
    if (!(await runtime.isTerminalRunningAgent(params.terminal))) {
      throw new OrchestrationError(
        'agent_unconfigured',
        `Terminal ${params.terminal} is not running a recognized agent.`
      )
    }
  }
  return resolvedWorktree
}

/** The start options a local start records on its Dispatch. */
export function workerStartOptionsOf(
  params: WorkerStartInput,
  topology: Awaited<ReturnType<typeof resolveLocalWorkerTopology>>,
  resolvedWorktree: { id: string } | null | undefined
) {
  const { requestedWorktree, createsWorktree, agent, launch, creationWorktree } = topology
  return {
    worktree: requestedWorktree,
    resolvedWorktreeId: resolvedWorktree?.id ?? null,
    name: params.name ?? null,
    repo: params.repo ?? creationWorktree?.repoId ?? null,
    baseBranch: params.baseBranch ?? null,
    terminal: params.terminal ?? null,
    agent: agent ?? null,
    claudeAccountId: params.claudeAccountId ?? null,
    codexAccountId: params.codexAccountId ?? null,
    launch: launch.receipt,
    timeoutMs: params.timeoutMs ?? 60_000,
    setup: createsWorktree ? (params.setup ?? 'run') : 'not_applicable',
    setupSource: createsWorktree
      ? params.setup
        ? 'explicit_request'
        : 'orchestration_default'
      : 'existing_worktree'
  }
}
