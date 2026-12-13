import type { CommandHandler } from '../dispatch'
import { RuntimeClientError } from '../runtime-client'
import {
  gameMcpServersMissingText,
  missingGameMcpServersOf,
  type GameMemberMcpInventory
} from '../../shared/orchestrator-game-member-mcp'
import { gameMemberMcpDefaultOf } from '../../shared/orchestrator-game-member-mcp-defaults'
import {
  gameLaunchChosenByOf,
  type GameTicketKind
} from '../../shared/orchestrator-game-ticket-kind'
import type { OrchestratorGameLead } from '../../shared/orchestrator-game-lead'
import { gameMcpGrantRefusalOf } from '../../shared/orchestrator-game-member-mcp-grant'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'
import {
  GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_ALLOWED_RUNTIME_CAPABILITY
} from '../../shared/protocol-version'
import { getRepoIdFromWorktreeId } from '../../shared/worktree/id'
import type { GameLaunchChoice, GameRemotePlacement } from './orchestrator-game-launch-options'
import { runtimeCapabilitiesOf } from './orchestrator-game-setup-queue'

type Client = Parameters<CommandHandler>[0]['client']

export const GAME_MCP_SERVERS_MISSING = 'mcp_servers_missing'
export const GAME_MCP_GRANT_REFUSED = 'mcp_grant_refused'

/** What `--mcp` gave the member, and the servers its host and account have that it left out. */
export type GameMemberMcpGrantReceipt = { granted: string[]; leftOut: string[] }

const MEMBER_MCP_KEY = 'orchestratorGame.orchestrator.memberMcp'

/**
 * The grant a launch carries: `--mcp`, else orca.yaml's memberMcp for the member's ticket kind.
 * Why Claude only for the project's: a Codex member has no strict config, so it is skipped, not refused.
 */
export function gameLaunchMcpGrantOf(args: {
  lead: Pick<OrchestratorGameLead, 'memberMcp'>
  agent: string
  overrides: { mcpGrant?: string[]; kind?: GameTicketKind }
  /** A review launch is a review whatever its title says. */
  kind: GameTicketKind | null
  itemTitle: string
  ticket: string
}): { grant?: string[]; grantSource?: string } {
  if (args.overrides.mcpGrant !== undefined) {
    return { grant: args.overrides.mcpGrant }
  }
  // Why a refusal: a grant that cannot be read must never launch the member on every server.
  if (args.lead.memberMcp?.error !== undefined) {
    throw new RuntimeClientError(
      GAME_MCP_GRANT_REFUSED,
      `${args.ticket}: ${args.lead.memberMcp.error}; fix it in orca.yaml, or pass --mcp to choose the servers.`
    )
  }
  const kind = args.kind ?? gameLaunchChosenByOf(args.overrides.kind ?? null, args.itemTitle).kind
  const configured =
    args.agent === 'claude' ? gameMemberMcpDefaultOf(args.lead.memberMcp, kind) : undefined
  return configured === undefined ? {} : { grant: configured, grantSource: MEMBER_MCP_KEY }
}

// Why refused, never warned: a member that silently loads every server defeats the grant.
const grantRefusal = (ticket: string, why: string, source = '--mcp'): RuntimeClientError =>
  new RuntimeClientError(
    GAME_MCP_GRANT_REFUSED,
    `${ticket}: ${source} ${why}; ${source === '--mcp' ? 'launch without --mcp' : 'pass --mcp to choose the servers, or fix it in orca.yaml'}.`
  )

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
 * in `orchestrator.mcpServers` or `--mcp` grants; warns and goes on when the host cannot tell, unless
 * there is a grant, which it then refuses. Returns what the grant gave and left out.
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
  /** `--mcp` or orca.yaml's memberMcp: the only servers the member may load; `[]` for none. */
  grant?: readonly string[]
  /** What named the grant, for the messages; `--mcp` unless orca.yaml gave it. */
  grantSource?: string
}): Promise<GameMemberMcpGrantReceipt | undefined> {
  const { agent, remoteAccount } = args.choice
  const required = args.skip ? [] : (args.required ?? [])
  const grant = args.grant
  const source = args.grantSource ?? '--mcp'
  if (grant === undefined && required.length === 0) {
    return undefined
  }
  if (grant && agent !== 'claude') {
    throw grantRefusal(
      args.ticket,
      `narrows only a Claude member's servers, not a ${agent} one's`,
      source
    )
  }
  const capabilities = grant ? await runtimeCapabilitiesOf(args.client) : []
  if (grant && !capabilities.includes(GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY)) {
    throw grantRefusal(args.ticket, 'needs a newer Orca app here; update or restart Orca', source)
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
  const warn = (reason: string): void => {
    if (grant !== undefined) {
      throw grantRefusal(args.ticket, `cannot be applied (${reason})`, source)
    }
    console.error(
      `Warning: ${args.ticket}: could not check MCP servers ${required.join(', ')} (${reason}); launching anyway.`
    )
  }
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
    return undefined
  }
  const account = inventory.account ?? args.account?.email ?? (args.remote ? remoteAccount : null)
  const where = `${args.remote ? args.remote.on : 'this host'} · ${account ?? 'its default Claude login'}`
  const refusal =
    grant && gameMcpGrantRefusalOf({ ticket: args.ticket, grant, where, inventory, source })
  if (refusal) {
    throw new RuntimeClientError(GAME_MCP_GRANT_REFUSED, refusal)
  }
  const outside = grant ? missingGameMcpServersOf(required, { servers: grant, connectors: [] }) : []
  if (outside.length > 0) {
    console.error(
      `Warning: ${args.ticket}: ${source} leaves out ${outside.join(', ')} from orchestrator.mcpServers; this member will not load ${outside.length > 1 ? 'them' : 'it'}.`
    )
  }
  const missing = missingGameMcpServersOf(required, inventory)
  if (missing.length === 0) {
    const given = { servers: grant ?? [], connectors: [] }
    return (
      grant && { granted: [...grant], leftOut: missingGameMcpServersOf(inventory.servers, given) }
    )
  }
  throw new RuntimeClientError(
    GAME_MCP_SERVERS_MISSING,
    gameMcpServersMissingText({ ticket: args.ticket, missing, where, inventory })
  )
}
