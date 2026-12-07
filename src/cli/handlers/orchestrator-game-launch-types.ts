import type { GameEffortPlan } from '../../shared/orchestrator-game-effort-plan'
import type { CommandHandler } from '../dispatch'
import type { GameLaunchedOnAccount } from '../../shared/orchestrator-game-account-usage'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'
import type { GameLaunchFlags, GameRemotePlacement } from './orchestrator-game-launch-options'
import type { GameLaunchResult } from './orchestrator-game-launch-result'
import type { memberWorktreeParamsOf } from './orchestrator-game-launch-worktree'
import type { GameReviewLaunch } from './orchestrator-game-review-launch'

type Client = Parameters<CommandHandler>[0]['client']

/** What workerStart answers a game launch. */
export type WorkerStartResult = Pick<
  GameLaunchResult,
  'runId' | 'taskId' | 'dispatchId' | 'state' | 'setupQueue' | 'lastError' | 'server'
> & {
  effects?: { kind: string; id?: string; action?: string; warning?: string }[]
  /** The host's own account for a member placed with --on; only its email crosses back (ORCA-798). */
  account?: { provider: string; email: string }
  /** A member placed with --on that runs on its host's global login, and why. */
  globalLogin?: 'no_account' | 'older_host'
}

type GameRemoteWhere = GameRemotePlacement & { worktree: string }

export type GameMemberWhere = Awaited<ReturnType<typeof memberWorktreeParamsOf>> | GameRemoteWhere

export type GameLaunchArgs = {
  client: Client
  state: OrchestratorGameState
  ticket: string
  repo: string | null
  flags: Map<string, string | boolean>
  cwd: string
  /** Replaces the project's launchPrompt for this member. */
  prompt?: string | null
  /** --agent, --model, --effort and --account, over the lead config. */
  overrides?: GameLaunchFlags
  /** The lead's own effort plan from --phase, over the kind default (ORCA-1603). */
  leadPlan?: GameEffortPlan
  /** Members this same command launched, so `auto` spreads them before game.state shows them. */
  launched?: GameLaunchedOnAccount
  /** Names this same command already gave, for the same reason. */
  namesTaken?: readonly string[]
  /** Tickets this same command put on the global login, which takes one member at a time. */
  onGlobalLogin?: readonly string[]
  /** A paired host instead of this Orca; named from the same roster as a local member. */
  remote?: GameRemotePlacement | null
  /** A ticket's independent reviewer; `ticket` is then its reviewer key (ORCA-1516). */
  review?: GameReviewLaunch
}
