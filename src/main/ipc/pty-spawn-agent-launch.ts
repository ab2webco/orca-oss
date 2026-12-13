import { z } from 'zod'
import { isTuiAgent } from '../../shared/tui-agent-config'
import type { TuiAgent } from '../../shared/types'
import type { PlannedAgentPaneLaunch } from '../runtime/orca-runtime'

export const AGENT_LAUNCH_REQUEST_INVALID = 'agent_launch_request_invalid'

// Only what a pane's own launch sends; a prompt rides the window's paste, never this command.
const paneLaunchSchema = z
  .object({
    launch: z
      .object({
        agent: z.custom<TuiAgent>(isTuiAgent),
        target: z.object({ kind: z.literal('existing'), worktree: z.string().min(1) }).strict(),
        agentArgs: z.string().nullable().optional(),
        cwd: z.string().min(1).optional(),
        sessionOptions: z.record(z.string(), z.string()).optional(),
        launchSource: z.unknown().optional()
      })
      .strict(),
    suppressStartupUpdatePrompt: z.boolean().optional()
  })
  .strict()

export type AgentPaneLaunchPlanner = {
  planAgentPaneLaunch: (
    worktreeId: string,
    request: { agent: TuiAgent; agentArgs?: string | null; sessionOptions?: Record<string, string> }
  ) => Promise<PlannedAgentPaneLaunch>
}

type SpawnArgsWithLaunch = {
  agentLaunch?: unknown
  command?: string
  env?: Record<string, string>
  launchConfig?: unknown
  launchAgent?: unknown
  startupCommandDelivery?: unknown
  telemetry?: unknown
  connectionId?: string | null
  worktreeId?: string
}

/** Upstream's pane agent launch: a pane's first spawn names its agent, and the host plans the command. */
export async function withPlannedAgentLaunch<T extends SpawnArgsWithLaunch>(
  args: T,
  planner: AgentPaneLaunchPlanner | undefined
): Promise<Omit<T, 'agentLaunch'>> {
  if (args.agentLaunch === undefined) {
    return args
  }
  const parsed = paneLaunchSchema.safeParse(args.agentLaunch)
  if (
    !parsed.success ||
    typeof args.worktreeId !== 'string' ||
    parsed.data.launch.target.worktree !== `id:${args.worktreeId}`
  ) {
    throw new Error(AGENT_LAUNCH_REQUEST_INVALID)
  }
  if (!planner) {
    throw new Error('runtime_unavailable')
  }
  const { launch } = parsed.data
  const planned = await planner.planAgentPaneLaunch(args.worktreeId, {
    agent: launch.agent,
    ...(launch.agentArgs !== undefined ? { agentArgs: launch.agentArgs } : {}),
    ...(launch.sessionOptions ? { sessionOptions: launch.sessionOptions } : {})
  })
  const {
    agentLaunch: _launch,
    command: _command,
    launchConfig: _config,
    launchAgent: _agent,
    startupCommandDelivery: delivery,
    telemetry: _telemetry,
    ...pane
  } = args
  const startupCommandDelivery =
    args.connectionId && delivery ? delivery : planned.startupCommandDelivery
  return {
    ...pane,
    command: planned.command,
    ...(planned.env ? { env: { ...args.env, ...planned.env } } : {}),
    ...(planned.launchConfig ? { launchConfig: planned.launchConfig } : {}),
    launchAgent: planned.launchAgent,
    ...(startupCommandDelivery ? { startupCommandDelivery } : {})
  } as Omit<T, 'agentLaunch'>
}
