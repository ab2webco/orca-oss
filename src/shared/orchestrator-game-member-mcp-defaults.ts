import { GAME_MCP_GRANT_MAX, parseGameMcpGrant } from './orchestrator-game-member-mcp-grant'
import { GAME_TICKET_KINDS, type GameTicketKind } from './orchestrator-game-ticket-kind'

/** orca.yaml's grants for members: `[]` is none, an absent entry is every server (ORCA-1669). */
export type GameMemberMcpDefaults = {
  default?: string[]
  /** Keyed by the ticket kind a member's launch derives (audit, implement, review, captures). */
  roles?: Partial<Record<GameTicketKind, string[]>>
  /** Why orca.yaml's value cannot be read; a launch refuses on it, never falling back to every server. */
  error?: string
}

const grantOf = (value: unknown): string[] | null => {
  if (value === 'none' || (Array.isArray(value) && value.length === 0)) {
    return []
  }
  const names = Array.isArray(value) ? value.map((one) => (typeof one === 'string' ? one : '')) : []
  // Why no comma: the list is parsed as `--mcp` text, where a comma splits names.
  return names.length > 0 && names.every((one) => !one.includes(','))
    ? parseGameMcpGrant(names.join(','))
    : null
}

/** The defaults a mapping gives, or why it cannot be read; `at` names the key in the message. */
export function parseGameMemberMcpDefaults(
  value: unknown,
  at: string
): GameMemberMcpDefaults | string {
  const text = `${at} must be a mapping of default and roles, each none or up to ${GAME_MCP_GRANT_MAX} MCP server names`
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return text
  }
  const raw = value as Record<string, unknown>
  const unknown = Object.keys(raw).find((key) => key !== 'default' && key !== 'roles')
  if (unknown !== undefined) {
    return `${at}.${unknown} is not a known setting; use default or roles`
  }
  const defaults: GameMemberMcpDefaults = {}
  if (raw.default !== undefined) {
    const grant = grantOf(raw.default)
    if (grant === null) {
      return `${at}.default must be none or up to ${GAME_MCP_GRANT_MAX} MCP server names`
    }
    defaults.default = grant
  }
  if (raw.roles !== undefined) {
    const roles = raw.roles
    if (typeof roles !== 'object' || roles === null || Array.isArray(roles)) {
      return `${at}.roles must be a mapping of ticket kind to MCP server names`
    }
    defaults.roles = {}
    for (const [kind, entry] of Object.entries(roles)) {
      const known = GAME_TICKET_KINDS.find((one) => one === kind)
      if (known === undefined) {
        return `${at}.roles.${kind} is not a ticket kind; use ${GAME_TICKET_KINDS.join(', ')}`
      }
      const grant = grantOf(entry)
      if (grant === null) {
        return `${at}.roles.${kind} must be none or up to ${GAME_MCP_GRANT_MAX} MCP server names`
      }
      defaults.roles[known] = grant
    }
  }
  return defaults
}

/** The grant orca.yaml gives a member of this kind: its role, else the default, else undefined (every server). */
export const gameMemberMcpDefaultOf = (
  defaults: GameMemberMcpDefaults | undefined,
  kind: GameTicketKind
): string[] | undefined => defaults?.roles?.[kind] ?? defaults?.default
