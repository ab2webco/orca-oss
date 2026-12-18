import { reviewedTicketOf } from './orchestrator-game-reviewer-key'
import { quoteStartupArg, type AgentStartupShell } from './tui-agent-startup-shell'

/**
 * What a member may do beyond its host's own approval mode (ORCA-1670). `default` adds nothing, as
 * before; `no-push` denies pushing, merging, enqueueing, approving and commenting on a PR.
 */
export const GAME_MEMBER_PERMISSIONS = ['default', 'no-push'] as const

export type GameMemberPermission = (typeof GAME_MEMBER_PERMISSIONS)[number]

/** The permissions the wire and the member record carry; `default` is their absence. */
export type GameMemberPermissionGrant = Exclude<GameMemberPermission, 'default'>

export function parseGameMemberPermission(text: string): GameMemberPermission | null {
  const value = text.trim().toLowerCase()
  return GAME_MEMBER_PERMISSIONS.find((one) => one === value) ?? null
}

export function isGameMemberPermissionGrant(value: unknown): value is GameMemberPermissionGrant {
  return value === 'no-push'
}

/**
 * Bash rules Claude refuses even under --dangerously-skip-permissions. The `:*` forms are for a Claude
 * too old for a `*` inside a rule; the others catch options before the verb (`git -C dir push`,
 * `gh -R o/r pr merge`). A rule never matches `bash -c '…'` or a script the member writes and runs.
 */
export const NO_PUSH_CLAUDE_DENY_RULES = [
  'Bash(git push:*)',
  'Bash(git *push*)',
  'Bash(gh pr merge:*)',
  'Bash(gh *pr merge*)',
  'Bash(gh pr review:*)',
  'Bash(gh *pr review*)',
  'Bash(gh pr comment:*)',
  'Bash(gh *pr comment*)',
  'Bash(gh api *pulls/*/merge*)',
  'Bash(gh api *mergePullRequest*)',
  'Bash(gh api *enqueuePullRequest*)',
  'Bash(glab mr merge:*)',
  'Bash(glab *mr merge*)',
  'Bash(glab mr approve:*)',
  'Bash(glab *mr approve*)',
  'Bash(glab mr note:*)',
  'Bash(glab *mr note*)'
] as const

const NO_PUSH_CLAUDE_ARG_PREFIX = '--disallowedTools='

/** The Claude args for a member's permission: one token, so it never takes the next word as a rule. */
export function claudeMemberPermissionArgsOf(
  permission: GameMemberPermissionGrant | undefined
): string[] {
  return permission === 'no-push'
    ? [`${NO_PUSH_CLAUDE_ARG_PREFIX}${NO_PUSH_CLAUDE_DENY_RULES.join(',')}`]
    : []
}

/**
 * The permission a launch gets: the lead's `--permission`, else `no-push` for a Claude reviewer
 * (`ORCA-12-REVIEW`), whose brief already forbids pushing and merging, else `default`.
 */
export function gameMemberPermissionOf(args: {
  flag: GameMemberPermission | undefined
  ticket: string
  agent: string
}): GameMemberPermission {
  if (args.flag) {
    return args.flag
  }
  return args.agent === 'claude' && reviewedTicketOf(args.ticket) !== null ? 'no-push' : 'default'
}

/** A member's agent args with its permission's args after them, quoted for the shell that runs it. */
export function withMemberPermissionAgentArgs<T extends string | null>(
  agentArgs: T,
  permission: GameMemberPermissionGrant | undefined,
  shell: AgentStartupShell
): T | string {
  const added = claudeMemberPermissionArgsOf(permission)
    .map((arg) => quoteStartupArg(arg, shell))
    .join(' ')
  // Why unchanged without one: a resume's `null` args mean "none", which a string would not keep.
  return added ? [agentArgs?.trim() ?? '', added].filter(Boolean).join(' ') : agentArgs
}

/** Whether a built launch command carries the permission's whole deny-list, not just a user's own. */
export function carriesMemberPermission(command: string | undefined): boolean {
  return command?.includes(claudeMemberPermissionArgsOf('no-push')[0]!) === true
}
