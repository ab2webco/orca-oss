import {
  GAME_GLOBAL_LOGIN_LABEL,
  gameGlobalLoginNoteOf,
  type GameGlobalLoginLaunch
} from './orchestrator-game-launch-account'
import { formatSetupQueue, type GameSetupQueue } from './orchestrator-game-setup-queue'
import { RuntimeClientError } from '../runtime-client'
import type { GameMemberMcpGrantReceipt } from './orchestrator-game-launch-mcp'
import { gamePermissionNoteOf } from './orchestrator-game-launch-permission'
import type { GameMemberPermissionGrant } from '../../shared/orchestrator-game-member-permission'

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
  /** workerStart's effects; `lineage_unresolved` and `hook_script_missing` ones carry a warning. */
  effects?: { kind?: string; action?: string; warning?: string; id?: string }[]
  /** The paired host a federated member runs on. */
  server?: { name?: string }
  /** The lead's folder the member runs in, which has no git for a worktree of its own. */
  folder?: string
  /** What `--mcp` granted and what the member's config has that it left out (ORCA-1669). */
  mcp?: GameMemberMcpGrantReceipt
  /** What `--permission`, or a reviewer's default, denies the member (ORCA-1670). */
  permission?: GameMemberPermissionGrant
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
  return `${launched.ticket}${launched.name ? ` (${launched.name})` : ''}: ${what}${launched.accountWhy ? `\n${launched.accountWhy}` : ''}${launched.globalLogin ? `\n${gameGlobalLoginNoteOf(launched)}` : ''}${launched.lastError ? `\n${launched.lastError}` : ''}${unnestedNoteOf(launched)}${deadHookNotesOf(launched)}${folderNoteOf(launched)}${mcpNoteOf(launched)}${gamePermissionNoteOf(launched.permission)}`
}

const mcpNoteOf = ({ mcp }: GameLaunchResult): string =>
  mcp
    ? `\nMCP servers: ${mcp.granted.join(', ') || 'none'}${mcp.leftOut.length ? ` (left out: ${mcp.leftOut.join(', ')})` : ''}.`
    : ''

const folderNoteOf = (launched: GameLaunchResult): string =>
  launched.folder
    ? `\nRuns in the folder ${launched.folder}: a folder without git has no worktree per member.`
    : ''

const unnestedNoteOf = (launched: GameLaunchResult): string => {
  const warning = launched.effects?.find((one) => one.action === 'lineage_unresolved')?.warning
  return warning ? `\nWarning: ${warning}` : ''
}

// Why once here: the member's Claude repeats the failure on every matching call (ORCA-1543).
const deadHookNotesOf = (launched: GameLaunchResult): string => {
  const where = launched.server?.name ? ` on ${launched.server.name}` : ''
  return (launched.effects ?? [])
    .filter((one) => one.action === 'hook_script_missing' && one.warning)
    .map((one) => `\nWarning${where}: ${one.warning}`)
    .join('')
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

/** A failed start whose pane was closed leaves nothing that may come up under the member's name. */
export function startLeftPane(effects: { kind?: string; action?: string }[] | undefined): boolean {
  return (
    effects?.some(
      (one) => one.kind === 'terminal' && one.action !== 'closed_after_failed_start'
    ) === true
  )
}
