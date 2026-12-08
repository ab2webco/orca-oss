import type { CommandHandler } from '../dispatch'
import { RuntimeClientError } from '../runtime-client'
import {
  gameMcpServersMissingText,
  missingGameMcpServersOf,
  type GameMemberMcpInventory
} from '../../shared/orchestrator-game-member-mcp'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'
import {
  GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_ALLOWED_RUNTIME_CAPABILITY
} from '../../shared/protocol-version'
import { getRepoIdFromWorktreeId } from '../../shared/worktree/id'
import type { GameLaunchChoice, GameRemotePlacement } from './orchestrator-game-launch-options'
import { runtimeCapabilitiesOf } from './orchestrator-game-setup-queue'

type Client = Parameters<CommandHandler>[0]['client']

export const GAME_MCP_SERVERS_MISSING = 'mcp_servers_missing'

// Why bounded: a paired host's status read and its account pick can stall behind a dead relay.
const MCP_CHECK_TIMEOUT_MS = 45_000

/** Why this Orca would strip an account input before the paired host gets it, or null when it keeps them. */
async function homeAccountInputsGapOf(
  client: Client,
  inputs: { allowed: boolean; excluded: readonly string[] | undefined }
): Promise<string | null> {
  if (!inputs.allowed && !inputs.excluded) {
    return null
  }
  const capabilities = await runtimeCapabilitiesOf(client)
  if (
    inputs.allowed &&
    !capabilities.includes(GAME_MEMBER_MCP_SERVERS_ALLOWED_RUNTIME_CAPABILITY)
  ) {
    return "this Orca cannot limit a paired host's account pick to this project's list; update or restart Orca"
  }
  if (
    inputs.excluded &&
    !capabilities.includes(GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY)
  ) {
    return `this Orca cannot keep a paired host's account pick off ${inputs.excluded.join(', ')}; update or restart Orca`
  }
  return null
}

/**
 * Refuses, before any effect, a member whose host and account lack an MCP server the project lists
 * in `orchestrator.mcpServers`; warns and goes on when the host cannot tell.
 */
export async function checkGameMemberMcpServers(args: {
  client: Client
  state: OrchestratorGameState
  ticket: string
  /** The agent, the paired host's selector, and orchestrator.accounts its `auto` picks from. */
  choice: Pick<GameLaunchChoice, 'agent' | 'remoteAccount' | 'allowedAccounts'>
  required: readonly string[] | undefined
  skip: boolean
  repo: string | null
  remote: GameRemotePlacement | null
  /** The local managed account the member is pinned to; absent for Orca's own selection. */
  account?: { id: string; email: string } | null
  /** Emails a paired host's pick must skip, as the start sends them: a reviewer's author (ORCA-1524). */
  excluded?: readonly string[]
}): Promise<void> {
  const { agent, remoteAccount } = args.choice
  const required = args.required ?? []
  if (args.skip || required.length === 0) {
    return
  }
  const lead = args.state.worktree?.id
  const repo =
    args.remote?.repo ?? args.repo ?? (lead ? `id:${getRepoIdFromWorktreeId(lead)}` : null)
  const allowedAccounts =
    args.remote && remoteAccount === 'auto' ? args.choice.allowedAccounts : undefined
  const excludedAccounts =
    args.remote && remoteAccount && args.excluded?.length ? args.excluded : undefined
  const params = {
    agent,
    ...(repo ? { repo } : {}),
    ...(args.remote
      ? {
          on: args.remote.on,
          ...(remoteAccount ? { account: remoteAccount } : {}),
          ...(allowedAccounts ? { allowedAccounts: [...allowedAccounts] } : {}),
          ...(excludedAccounts ? { excludedAccounts: [...excludedAccounts] } : {})
        }
      : args.account
        ? { claudeAccountId: args.account.id }
        : {})
  }
  const warn = (reason: string): void =>
    console.error(
      `Warning: ${args.ticket}: could not check MCP servers ${required.join(', ')} (${reason}); launching anyway.`
    )
  let inventory: GameMemberMcpInventory
  try {
    // Why: an older Orca here strips these, so the paired host's auto would name another account.
    const gap = await homeAccountInputsGapOf(args.client, {
      allowed: Boolean(allowedAccounts),
      excluded: excludedAccounts
    })
    if (gap !== null) {
      warn(gap)
      return
    }
    inventory = (
      await args.client.call<GameMemberMcpInventory>('game.memberMcpServers', params, {
        timeoutMs: MCP_CHECK_TIMEOUT_MS
      })
    ).result
  } catch (error) {
    // Why never blocking here: an older Orca has no such read, and the start reports its own errors.
    warn(error instanceof Error ? error.message : String(error))
    return
  }
  if (!inventory.checked) {
    warn(inventory.reason)
    return
  }
  const missing = missingGameMcpServersOf(required, inventory)
  if (missing.length === 0) {
    return
  }
  const account = inventory.account ?? args.account?.email ?? (args.remote ? remoteAccount : null)
  const where = `${args.remote ? args.remote.on : 'this host'} · ${account ?? 'its default Claude login'}`
  throw new RuntimeClientError(
    GAME_MCP_SERVERS_MISSING,
    gameMcpServersMissingText({ ticket: args.ticket, missing, where, inventory })
  )
}
