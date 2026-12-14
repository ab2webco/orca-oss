import type { TeamAgentFacts } from '../../../../shared/team-panel-model-types'

/** `game.memberMcpServers` params: what the agent would load where it runs (ORCA-1652, read-only). */
export type AgentMcpParams = {
  agent?: string
  claudeAccountId?: string
  account?: string
  repo?: string
  on?: string
}

export type AgentMcpView =
  | { kind: 'listed'; servers: string[]; connectors: string[]; account: string | null }
  | { kind: 'unread'; reason: string | null }

export function agentMcpParamsOf(
  card: Pick<TeamAgentFacts, 'agentType' | 'account' | 'host'>,
  repoId: string | null
): AgentMcpParams {
  const agent = card.agentType ?? undefined
  if (card.host.kind === 'remote') {
    // Why by email and no project: the paired host resolves the account and repo against its own.
    return {
      ...(agent ? { agent } : {}),
      ...(card.account ? { account: card.account.email } : {}),
      on: card.host.name
    }
  }
  return {
    ...(agent ? { agent } : {}),
    ...(card.account?.id ? { claudeAccountId: card.account.id } : {}),
    ...(repoId ? { repo: repoId } : {})
  }
}

const stringsOf = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((one) => typeof one === 'string') ? [...value].sort() : null

/** Why parse: a paired host may run another build, and a malformed answer is not "no servers". */
export function agentMcpViewOf(result: unknown): AgentMcpView {
  if (typeof result !== 'object' || result === null) {
    return { kind: 'unread', reason: null }
  }
  const fields = result as Record<string, unknown>
  if (fields.checked === false) {
    return { kind: 'unread', reason: typeof fields.reason === 'string' ? fields.reason : null }
  }
  const servers = stringsOf(fields.servers)
  const connectors = stringsOf(fields.connectors)
  if (fields.checked !== true || !servers || !connectors) {
    return { kind: 'unread', reason: null }
  }
  return {
    kind: 'listed',
    servers,
    connectors,
    account: typeof fields.account === 'string' ? fields.account : null
  }
}
