/** What the lead needs to resume a member after Orca or the machine restarts: `orca game resume-members`. */

import { gameEffortPlanOf, type GameEffortPlan } from './orchestrator-game-effort-plan'
import { GAME_MCP_GRANT_MAX } from './orchestrator-game-member-mcp-grant'
import {
  isGameMemberPermissionGrant,
  type GameMemberPermissionGrant
} from './orchestrator-game-member-permission'
import { GAME_MEMBER_TEXT_MAX } from './orchestrator-game-member-session-merge'
import { savedWorktreeId, savedWorktreeIdFields } from './orchestrator-game-member-worktree-id'

export const GAME_MEMBER_SESSIONS_VERSION = 1
export {
  GAME_MEMBER_SESSIONS_MAX,
  mergeGameMemberSession
} from './orchestrator-game-member-session-merge'

export type GameMemberSession = {
  /** Upper-case ticket id; one entry per ticket in a project. */
  ticket: string
  name: string | null
  runId: string
  taskId: string
  dispatchId: string | null
  worktreeId: string | null
  branch: string | null
  agent: string | null
  /** The managed account the member runs on (Claude or Codex id); null for Orca's own selection. */
  accountId: string | null
  account: string | null
  /** The agent's own conversation id (Claude `session_id`), learned once the member is live. */
  sessionId: string | null
  lastState: string | null
  launchedAt: string
  updatedAt: string
  /** Set for an agent `game adopt` took: its own tab, resumed there and never relaunched (ORCA-1141). */
  adoptedPaneKey?: string
  /** The lead's per-phase model and effort for this ticket, or the kind's seed (ORCA-1242). */
  effortPlan?: GameEffortPlan
  /** The only MCP servers the member's Claude loads, reapplied on relaunch and resume; absent: all (ORCA-1669). */
  mcpGrant?: string[]
  /** What the member's Claude is denied, reapplied on relaunch and resume; absent: its host's mode (ORCA-1670). */
  permission?: GameMemberPermissionGrant
}

/** `mcpGrant: null` drops the saved grant, and `permission: null` the saved permission. */
export type GameMemberSessionPatch = {
  ticket: string
  mcpGrant?: string[] | null
  permission?: GameMemberPermissionGrant | null
} & Partial<Omit<GameMemberSession, 'ticket' | 'updatedAt' | 'mcpGrant' | 'permission'>>

/** Keys a newer Orca added that this one does not know; a rewrite puts them back where they were. */
export type GameMemberSessionsKept = {
  file: Record<string, unknown>
  members: Record<string, Record<string, unknown>>
}

export type GameMemberSessionsRead =
  | { ok: true; members: GameMemberSession[]; kept?: GameMemberSessionsKept }
  | { ok: false; reason: string; newer?: true }

const TEXT_MAX = GAME_MEMBER_TEXT_MAX
const NULLABLE_FIELDS = [
  'name',
  'dispatchId',
  'worktreeId',
  'branch',
  'agent',
  'accountId',
  'account',
  'sessionId',
  'lastState'
] as const
const REQUIRED_FIELDS = ['ticket', 'runId', 'taskId', 'launchedAt', 'updatedAt'] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= TEXT_MAX

function parseMember(raw: unknown): GameMemberSession | null {
  if (!isRecord(raw)) {
    return null
  }
  if (!REQUIRED_FIELDS.every((key) => isText(raw[key]))) {
    return null
  }
  if (!NULLABLE_FIELDS.every((key) => raw[key] === null || isText(raw[key]))) {
    return null
  }
  const member = Object.fromEntries(
    [...REQUIRED_FIELDS, ...NULLABLE_FIELDS].map((key) => [key, raw[key]])
  ) as GameMemberSession
  const effortPlan = gameEffortPlanOf(raw.effortPlan)
  const mcpGrant = mcpGrantOf(raw.mcpGrant)
  return {
    ...member,
    ticket: member.ticket.toUpperCase(),
    worktreeId: savedWorktreeId(member.worktreeId, raw.fullWorktreeId, TEXT_MAX),
    ...(isText(raw.adoptedPaneKey) ? { adoptedPaneKey: raw.adoptedPaneKey } : {}),
    ...(effortPlan ? { effortPlan } : {}),
    ...(mcpGrant ? { mcpGrant } : {}),
    ...(isGameMemberPermissionGrant(raw.permission) ? { permission: raw.permission } : {})
  }
}

// Why strict: a grant read wider than it was saved would start a member on servers it was denied.
function mcpGrantOf(raw: unknown): string[] | null {
  return Array.isArray(raw) && raw.length <= GAME_MCP_GRANT_MAX && raw.every(isText)
    ? [...raw]
    : null
}

/**
 * Whether the file holds an `mcpGrant` for this ticket that this Orca cannot read. It stays an unknown
 * key, and a member read without it would start on every server, so callers must refuse (ORCA-1669).
 */
export function hasUnreadableMcpGrant(
  kept: GameMemberSessionsKept | undefined,
  ticket: string
): boolean {
  const raw = kept?.members[ticket.toUpperCase()]?.mcpGrant
  return raw !== undefined && raw !== null
}

/** Whether the file holds a `permission` for this ticket that this Orca cannot read; resuming without it would widen the member. */
export function hasUnreadableMemberPermission(
  kept: GameMemberSessionsKept | undefined,
  ticket: string
): boolean {
  const raw = kept?.members[ticket.toUpperCase()]?.permission
  return raw !== undefined && raw !== null
}

/** The kept keys without one member's `key`, for a write that replaces what that key held. */
export function withoutKeptMemberKey(
  kept: GameMemberSessionsKept | undefined,
  ticket: string,
  key: string
): GameMemberSessionsKept | undefined {
  const own = kept?.members[ticket.toUpperCase()]
  if (!kept || !own || !(key in own)) {
    return kept
  }
  const { [key]: _dropped, ...rest } = own
  const members = { ...kept.members }
  if (Object.keys(rest).length > 0) {
    members[ticket.toUpperCase()] = rest
  } else {
    delete members[ticket.toUpperCase()]
  }
  return { file: kept.file, members }
}

const MEMBER_KEYS: ReadonlySet<string> = new Set([
  ...REQUIRED_FIELDS,
  ...NULLABLE_FIELDS,
  'fullWorktreeId',
  'adoptedPaneKey'
])
const knownKeysOf = (member: GameMemberSession): ReadonlySet<string> =>
  new Set([
    ...MEMBER_KEYS,
    ...(member.effortPlan ? ['effortPlan'] : []),
    ...(member.mcpGrant ? ['mcpGrant'] : []),
    ...(member.permission ? ['permission'] : [])
  ])
const FILE_KEYS: ReadonlySet<string> = new Set(['version', 'members'])

const keysOutside = (
  raw: Record<string, unknown>,
  known: ReadonlySet<string>
): Record<string, unknown> =>
  Object.fromEntries(Object.entries(raw).filter(([key]) => !known.has(key)))

/**
 * Strict on purpose: a file this Orca cannot read whole is reported, never read as empty, so the next
 * write cannot silently replace what an older or newer Orca saved.
 */
export function parseGameMemberSessionsFile(text: string): GameMemberSessionsRead {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'the saved members file is damaged (not JSON)' }
  }
  if (!isRecord(parsed) || typeof parsed.version !== 'number') {
    return { ok: false, reason: 'the saved members file has no version' }
  }
  if (parsed.version > GAME_MEMBER_SESSIONS_VERSION) {
    return {
      ok: false,
      reason: `the saved members file is from a newer Orca (version ${parsed.version})`,
      newer: true
    }
  }
  if (parsed.version !== GAME_MEMBER_SESSIONS_VERSION || !Array.isArray(parsed.members)) {
    return { ok: false, reason: `the saved members file is damaged (version ${parsed.version})` }
  }
  const members: GameMemberSession[] = []
  const kept: GameMemberSessionsKept = { file: keysOutside(parsed, FILE_KEYS), members: {} }
  for (const [index, raw] of parsed.members.entries()) {
    const member = parseMember(raw)
    if (!member || !isRecord(raw)) {
      return {
        ok: false,
        reason: `the saved members file has a malformed member (entry ${index + 1})`
      }
    }
    members.push(member)
    // Why an unread plan or grant stays an unknown key: the next write must not drop its bytes.
    const extra = keysOutside(raw, knownKeysOf(member))
    if (Object.keys(extra).length > 0) {
      kept.members[member.ticket] = extra
    }
  }
  const keepsAny = Object.keys(kept.file).length > 0 || Object.keys(kept.members).length > 0
  return keepsAny ? { ok: true, members, kept } : { ok: true, members }
}

// Why the kept keys: an older Orca must not drop the optional fields a newer one added (game-data-migrations rule 1).
export function serializeGameMemberSessions(
  members: readonly GameMemberSession[],
  kept?: GameMemberSessionsKept
): string {
  return JSON.stringify({
    ...kept?.file,
    version: GAME_MEMBER_SESSIONS_VERSION,
    members: members.map((member) => ({
      ...kept?.members[member.ticket],
      ...member,
      ...savedWorktreeIdFields(member.worktreeId, TEXT_MAX)
    }))
  })
}

/** What `orca game resume-members` needs to bind a fresh dispatch to a member's own task. */
export type GameMemberResumeTarget = Pick<
  GameMemberSession,
  'ticket' | 'name' | 'runId' | 'taskId' | 'worktreeId' | 'agent' | 'accountId' | 'account'
> & {
  /** The dispatch a failed or blocked task is retried from; absent for a ready task. */
  retryOf?: string
  /** The MCP servers the relaunch is limited to (ORCA-1669). */
  mcpGrant?: string[]
  /** What the relaunch's Claude is denied (ORCA-1670). */
  permission?: GameMemberPermissionGrant
}

/** `resumed`: its conversation runs again in `terminal`; `relaunch`: start a new agent on its task. */
export type GameMemberResumeOutcome =
  | { outcome: 'resumed'; terminal: string; member: GameMemberResumeTarget; adopted?: true }
  | { outcome: 'relaunch'; member: GameMemberResumeTarget; note?: string }
  | { outcome: 'finished'; ticket: string }
  | { outcome: 'missing'; ticket: string; reason: string }

/**
 * Why a paused member is not live while its terminal is still open (ORCA-754): `unsubmitted`, its
 * brief was written and no turn started; `terminal-open`, past that but not reporting.
 */
export type GamePausedCause = 'unsubmitted' | 'terminal-open'

export type GamePausedCauseOf = (
  member: GameMemberSession
) => { cause: GamePausedCause; terminal: string } | null

/** A member the project had live that is not live now: what `game fleet` and the lead show as paused. */
export type GamePausedMember = {
  ticket: string
  name: string | null
  agent: string | null
  account: string | null
  branch: string | null
  lastState: string | null
  /** Whether its own conversation can be resumed; without one it is relaunched in its worktree. */
  resumable: boolean
  /** The orchestration run that owns its task; the lead binds it before resuming. */
  runId: string
  since: string
  /** Absent when its terminal is gone, as after a restart; older hosts never send it. */
  cause?: GamePausedCause
  /** The member's still-open terminal, sent with `cause`. */
  terminal?: string
  /** Its saved worktree no longer exists, so only `--discard` clears it (ORCA-832). */
  worktreeGone?: true
}

/**
 * Every saved member not live now, except the ones that finished. Why the worktrees: a pane that
 * leads no one still sees the lead's members running there, and nothing resumes over a live agent.
 */
export function pausedMembersOf(
  members: readonly GameMemberSession[],
  live: { tickets: ReadonlySet<string>; worktreeIds: ReadonlySet<string> },
  /** Tasks whose start is queued or running on the host: on their way, not paused. */
  startingTaskIds: ReadonlySet<string> = new Set(),
  causeOf: GamePausedCauseOf = () => null,
  /** Saved worktrees whose repo answered without them (ORCA-832). */
  goneWorktreeIds: ReadonlySet<string> = new Set()
): GamePausedMember[] {
  return members
    .filter(
      (one) =>
        one.lastState !== 'finished' &&
        !live.tickets.has(one.ticket) &&
        !startingTaskIds.has(one.taskId) &&
        !(one.worktreeId !== null && live.worktreeIds.has(one.worktreeId))
    )
    .map((one) => {
      const gone = one.worktreeId !== null && goneWorktreeIds.has(one.worktreeId)
      return {
        ticket: one.ticket,
        name: one.name,
        agent: one.agent,
        account: one.account,
        branch: one.branch,
        lastState: one.lastState,
        resumable: !gone && one.sessionId !== null && one.worktreeId !== null,
        runId: one.runId,
        since: one.updatedAt,
        ...causeOf(one),
        ...(gone ? { worktreeGone: true as const } : {})
      }
    })
}

/** A saved member whose worktree runs an agent this lead does not list; never resumed over it. */
export type GameUnlistedMember = {
  ticket: string
  name: string | null
  branch: string | null
  worktreeId: string
}

// Why apart from paused: "Would resume: none" read as no member at all (ORCA-764).
export function unlistedMembersOf(
  members: readonly GameMemberSession[],
  live: { tickets: ReadonlySet<string>; worktreeIds: ReadonlySet<string> },
  startingTaskIds: ReadonlySet<string> = new Set()
): GameUnlistedMember[] {
  return members.flatMap((one) =>
    one.lastState !== 'finished' &&
    !live.tickets.has(one.ticket) &&
    !startingTaskIds.has(one.taskId) &&
    one.worktreeId !== null &&
    live.worktreeIds.has(one.worktreeId)
      ? [{ ticket: one.ticket, name: one.name, branch: one.branch, worktreeId: one.worktreeId }]
      : []
  )
}
