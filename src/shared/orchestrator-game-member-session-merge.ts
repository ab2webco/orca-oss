import { sameGameEffortPlan } from './orchestrator-game-effort-plan'
import { WORKTREE_ID_MAX } from './orchestrator-game-member-worktree-id'
import type { GameMemberSession, GameMemberSessionPatch } from './orchestrator-game-member-sessions'

// Why 50: a few times the 12-member cap, so finished members the lead never swept still fit.
export const GAME_MEMBER_SESSIONS_MAX = 50
export const GAME_MEMBER_TEXT_MAX = 200

// Why: the parser refuses a long, empty or missing field, and no patch may make the file unreadable.
const clipped = (patch: GameMemberSessionPatch): GameMemberSessionPatch =>
  Object.fromEntries(
    Object.entries(patch)
      .filter((entry) => entry[1] !== undefined && entry[1] !== '')
      .map(([key, value]) => [
        key,
        typeof value === 'string'
          ? value.slice(0, key === 'worktreeId' ? WORKTREE_ID_MAX : GAME_MEMBER_TEXT_MAX)
          : value
      ])
  ) as GameMemberSessionPatch

/**
 * Upserts one member by ticket. Returns `members` itself when nothing changed, so a caller can skip
 * the write; a member it does not hold yet is only added with its task and run.
 */
export function mergeGameMemberSession(
  members: readonly GameMemberSession[],
  patch: GameMemberSessionPatch,
  now: string
): GameMemberSession[] {
  patch = clipped(patch)
  const ticket = patch.ticket.toUpperCase()
  const index = members.findIndex((one) => one.ticket === ticket)
  const current = members[index]
  if (!current) {
    if (!patch.taskId || !patch.runId) {
      return members as GameMemberSession[]
    }
    const added: GameMemberSession = {
      name: null,
      dispatchId: null,
      worktreeId: null,
      branch: null,
      agent: null,
      accountId: null,
      account: null,
      sessionId: null,
      lastState: null,
      launchedAt: now,
      ...patch,
      mcpGrant: patch.mcpGrant ?? undefined,
      permission: patch.permission ?? undefined,
      ticket,
      runId: patch.runId,
      taskId: patch.taskId,
      updatedAt: now
    }
    return [...members, added].slice(-GAME_MEMBER_SESSIONS_MAX)
  }
  // Why keep launchedAt: a relaunch on the same task is the same member's work.
  const {
    launchedAt: _launchedAt,
    ticket: _ticket,
    effortPlan,
    mcpGrant,
    permission,
    ...changes
  } = patch
  // Why: a relaunch re-seeds the kind's plan, which must never replace the one the lead wrote.
  const keepsPlan =
    !effortPlan ||
    sameGameEffortPlan(effortPlan, current.effortPlan) ||
    (effortPlan.source === 'kind' && current.effortPlan?.source === 'lead')
  if (!keepsPlan) {
    Object.assign(changes, { effortPlan })
  }
  const grantChanged =
    mcpGrant !== undefined && JSON.stringify(mcpGrant) !== JSON.stringify(current.mcpGrant ?? null)
  const permissionChanged = permission !== undefined && permission !== (current.permission ?? null)
  const changed =
    grantChanged ||
    permissionChanged ||
    (Object.keys(changes) as (keyof typeof changes)[]).some(
      (key) => changes[key] !== undefined && changes[key] !== current[key]
    )
  if (!changed) {
    return members as GameMemberSession[]
  }
  const defined = Object.fromEntries(
    Object.entries(changes).filter((entry) => entry[1] !== undefined)
  )
  const { mcpGrant: savedGrant, permission: savedPermission, ...kept } = current
  const next = members.slice()
  next[index] = {
    ...kept,
    ...(mcpGrant === null || !savedGrant ? {} : { mcpGrant: savedGrant }),
    ...(permission === null || !savedPermission ? {} : { permission: savedPermission }),
    ...defined,
    ...(mcpGrant ? { mcpGrant } : {}),
    ...(permission ? { permission } : {}),
    updatedAt: now
  }
  return next
}
