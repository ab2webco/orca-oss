import {
  GAME_GLOBAL_LOGIN_LABEL,
  gameGlobalLoginNoteOf,
  type GameGlobalLoginLaunch
} from './orchestrator-game-launch-account'
import { formatSetupQueue, type GameSetupQueue } from './orchestrator-game-setup-queue'
import { RuntimeClientError } from '../runtime-client'

export type GameLaunchResult = GameGlobalLoginLaunch & {
  ticket: string
  /** The scene character the member was named after; absent once the roster ran out. */
  name?: string
  agent: string
  /** The managed account's email and id; absent when Orca's own account selection applies. */
  account?: string
  accountId?: string
  /** Why `auto` picked the account. */
  accountWhy?: string
  runId: string
  taskId: string
  /** Absent while the member waits for the host's setup slot. */
  dispatchId?: string
  state: string
  setupQueue?: GameSetupQueue
  lastError?: string
  /** workerStart's effects; a `lineage_unresolved` one says why the member is not under the lead. */
  effects?: { action?: string; warning?: string }[]
  /** The lead's folder the member runs in, which has no git for a worktree of its own. */
  folder?: string
}

export const formatGameLaunch = (launched: GameLaunchResult): string => {
  const who = [
    launched.agent,
    launched.account ?? (launched.globalLogin ? GAME_GLOBAL_LOGIN_LABEL : undefined)
  ]
    .filter(Boolean)
    .join(' · ')
  const what = launched.setupQueue
    ? formatSetupQueue(launched.setupQueue, who)
    : `member ${launched.dispatchId} [${launched.state}] ${who}`
  return `${launched.ticket}${launched.name ? ` (${launched.name})` : ''}: ${what}${launched.accountWhy ? `\n${launched.accountWhy}` : ''}${launched.globalLogin ? `\n${gameGlobalLoginNoteOf(launched)}` : ''}${launched.lastError ? `\n${launched.lastError}` : ''}${unnestedNoteOf(launched)}${folderNoteOf(launched)}`
}

const folderNoteOf = (launched: GameLaunchResult): string =>
  launched.folder
    ? `\nRuns in the folder ${launched.folder}: a folder without git has no worktree per member.`
    : ''

const unnestedNoteOf = (launched: GameLaunchResult): string => {
  const warning = launched.effects?.find((one) => one.action === 'lineage_unresolved')?.warning
  return warning ? `\nWarning: ${warning}` : ''
}

/** A queued member is on its way, not a failed launch. */
export const isLaunchUnderway = (launched: GameLaunchResult): boolean =>
  launched.state === 'ready' || launched.state === 'queued'

/** A member that is not under way fails the launch with the result in its data: `--json` said ok:true for it (ORCA-977). */
export const launchNotStartedError = (launched: GameLaunchResult): RuntimeClientError =>
  new RuntimeClientError(
    'agent_not_started',
    `The member did not start. ${formatGameLaunch(launched)}`,
    launched
  )

export function assertLaunchUnderway(launched: GameLaunchResult): void {
  if (!isLaunchUnderway(launched)) {
    throw launchNotStartedError(launched)
  }
}
