import type { CommandHandler } from '../dispatch'
import { RuntimeClientError } from '../runtime-client'
import type { RuntimeRpcSuccess } from '../../shared/runtime-rpc-envelope'
import type { GameEvent, GameEventKind } from '../../shared/orchestrator-game-events'
import {
  gameHostStartBlocksOf,
  type GameHostStartBlock
} from '../../shared/orchestrator-game-host-start-block'
import type { GameEffortPlan } from '../../shared/orchestrator-game-effort-plan'
import type { GameMemberPermissionGrant } from '../../shared/orchestrator-game-member-permission'
import type { GameAgent, OrchestratorGameState } from '../../shared/orchestrator-game-state'
import type { GameDropTarget } from '../../shared/orchestrator-game-dropped-agents'
import { ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'

type Client = Parameters<CommandHandler>[0]['client']

// Why the caller's own env: a member's board is its lead's, which the host resolves from its terminal.
export const gameBoardCaller = () => ({
  worktreeId: process.env.ORCA_WORKTREE_ID,
  terminalHandle: process.env.ORCA_TERMINAL_HANDLE
})

// Why: a remote member's lead is on another host, so that host finds no parent pane for it.
export const gameCallerRole = (): { role?: 'member' } =>
  process.env.ORCA_GAME_ROLE?.trim().toLowerCase() === 'member' ? { role: 'member' } : {}

// Why: the game mod runs inside the Agent Teams pane, so the pane's own env names its worktree.
// Why retryWhenBusy: a busy runtime answered `game fleet` with "not running" (ORCA-1338).
export const readCallerGameState = (client: Client) =>
  client.call<OrchestratorGameState>(
    'game.state',
    {
      worktreeId: process.env.ORCA_WORKTREE_ID,
      terminalHandle: process.env.ORCA_TERMINAL_HANDLE,
      paneKey: process.env.ORCA_PANE_KEY,
      ...gameCallerRole()
    },
    { retryWhenBusy: true }
  )

export function optionalText(
  flags: Map<string, string | boolean>,
  name: string
): string | undefined {
  const raw = flags.get(name)
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

export function sinceOf(flags: Map<string, string | boolean>): string | undefined {
  const since = optionalText(flags, 'since')
  if (since !== undefined && Number.isNaN(Date.parse(since))) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--since must be a date like 2026-10-15 or 2026-10-15T09:00, not "${since}".`
    )
  }
  return since
}

/** A board RPC; an Orca older than it gets a clear update message instead of a bare error. */
export async function callGameBoard<T>(
  client: Client,
  method: string,
  params: Record<string, unknown>,
  what: string
): Promise<RuntimeRpcSuccess<T>> {
  try {
    return await client.call<T>(method, params)
  } catch (error) {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'incompatible_runtime',
        `The connected Orca Lab does not keep game ${what} yet. Update or restart Orca Lab.`
      )
    }
    throw error
  }
}

export type GameEventDraft = {
  kind: GameEventKind
  ticket?: string
  text?: string
  key?: string
  /** The paired host a member start ran on, for placement to skip one that stalls at startup. */
  host?: string
}

/** Posts what a command did or saw; never fails it, since an older Orca keeps no events. */
export async function postGameEvents(
  client: Client,
  drafts: readonly GameEventDraft[]
): Promise<void> {
  for (const draft of drafts) {
    await client.call('game.eventPost', { ...gameBoardCaller(), ...draft }).catch(() => undefined)
  }
}

/** Each paired host whose last member start stopped at agent startup; none when the board cannot be read. */
export async function readGameHostStartBlocks(
  client: Client
): Promise<Map<string, GameHostStartBlock>> {
  const events = await client
    .call<{ events?: GameEvent[] }>('game.events', gameBoardCaller())
    .then(({ result }) => (Array.isArray(result?.events) ? result.events : []))
    .catch(() => [])
  return gameHostStartBlocksOf(events)
}

/** Saves what the lead needs to resume a member after a restart; never fails the launch it rides on. */
export async function recordGameMember(
  client: Client,
  member: {
    ticket: string
    effortPlan?: GameEffortPlan
    mcpGrant?: string[] | null
    permission?: GameMemberPermissionGrant | null
  } & Record<string, string | string[] | GameEffortPlan | null | undefined>
): Promise<void> {
  await client.call('game.memberRecord', { ...gameBoardCaller(), member }).catch(() => undefined)
}

/** Drops a member record a refused launch left, so it never reads as paused; never fails the caller. */
export async function forgetGameMember(client: Client, ticket: string): Promise<void> {
  await client
    .call('game.memberDiscard', { ...gameBoardCaller(), tickets: [ticket] })
    .catch(() => undefined)
}

/** Takes one session out of the lead's fleet, or back in; the caller names it by its drop target (ORCA-1485). */
export async function setGameAgentDropped(
  client: Client,
  agent: GameAgent,
  target: GameDropTarget,
  name: string,
  dropped: boolean
): Promise<void> {
  const params = {
    ...gameBoardCaller(),
    agent: { ...target, name, ticket: ticketOfMember(agent) }
  }
  await callGameBoard(client, 'game.fleetDrop', { ...params, dropped }, 'fleet drops')
}
