import { callRuntimeRpc, type RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { parsePaneKey } from '../../../../shared/stable-pane-id'
import {
  isWebTerminalSurfaceTabId,
  toHostSessionTabId,
  toWebTerminalSurfaceTabId
} from '../../../../shared/terminal-surface-id'
import type { OrchestratorGameState } from '../../../../shared/orchestrator-game-state'
import {
  parseGameHistoryRecord,
  type GameHistoryRecord
} from '../../../../shared/orchestrator-game-history'
import { hasRuntimeRpcErrorCode } from '@/runtime/runtime-rpc-result'
import {
  parseGameOwnerQuestion,
  type GameOwnerQuestion
} from '../../../../shared/orchestrator-game-owner-questions'

const TEAM_RPC_TIMEOUT_MS = 15_000

/** The lead mod's own caller identity; game.state lists members only for the lead's pane. */
export type TeamLeadCaller = {
  worktreeId: string
  terminalHandle: string
  paneKey: string
  /** The host cannot show its agent running (ORCA-1479). */
  unproven?: true
}

/**
 * `paneKey` is absent from a host older than ORCA-1130, and on a pane the host has not placed.
 * `worktreeId` is where the lead registered; absent from an older CLI's registration.
 */
export type TeamLeadListing = {
  handle: string
  paneKey?: string
  worktreeId?: string
  unproven?: true
  /** The project key, the lead's name and when it registered, for the sidebar's Leads block. */
  project?: string
  label?: string
  since?: string
}

/** `game.leads`: live leads, and the panes of leads a restarted host is still bringing back. */
export type TeamLeadRoster = { leads: TeamLeadListing[]; restoring: string[] }

const unprovenOf = (lead: TeamLeadListing): { unproven?: true } =>
  lead.unproven ? { unproven: true } : {}

// Why both ids: this window mirrors a paired host's tab under its own id (ORCA-1694).
const worktreeIdOfHostTab = (
  tabId: string,
  worktreeIdOfTab: (tabId: string) => string | null
): string | null => worktreeIdOfTab(tabId) ?? worktreeIdOfTab(toWebTerminalSurfaceTabId(tabId))

/** A pane key as its host writes it; game.state finds the lead's members only by that one (ORCA-1694). */
function hostPaneKeyOf(paneKey: string): string {
  const parsed = parsePaneKey(paneKey)
  if (!parsed || !isWebTerminalSurfaceTabId(parsed.tabId)) {
    return paneKey
  }
  const hostTabId = toHostSessionTabId(parsed.tabId)
  return hostTabId.includes(':') ? paneKey : `${hostTabId}:${parsed.leafId}`
}

/**
 * The live lead whose pane sits in one of the active project's worktrees, or `restoring` while the
 * host brings one back after a restart.
 */
export function findTeamLeadCaller(args: {
  leads: readonly TeamLeadListing[]
  restoring?: readonly string[]
  entries: Readonly<Record<string, { paneKey: string; terminalHandle?: string }>>
  worktreeIdOfTab: (tabId: string) => string | null
  repoWorktreeIds: ReadonlySet<string>
}): TeamLeadCaller | 'restoring' | null {
  const worktreeOf = (paneKey: string): string | null => {
    const tabId = parsePaneKey(paneKey)?.tabId
    const worktreeId = tabId ? worktreeIdOfHostTab(tabId, args.worktreeIdOfTab) : null
    return worktreeId && args.repoWorktreeIds.has(worktreeId) ? worktreeId : null
  }
  for (const lead of args.leads) {
    const worktreeId = lead.paneKey ? worktreeOf(lead.paneKey) : null
    if (lead.paneKey && worktreeId) {
      return { worktreeId, terminalHandle: lead.handle, paneKey: lead.paneKey, ...unprovenOf(lead) }
    }
  }
  // Why still read agent status: an older host lists no pane, and a paired host's may not be local.
  const handles = new Set(args.leads.map((lead) => lead.handle))
  for (const entry of Object.values(args.entries)) {
    if (!entry.terminalHandle || !handles.has(entry.terminalHandle)) {
      continue
    }
    const worktreeId = worktreeOf(entry.paneKey)
    if (worktreeId) {
      const paneKey = hostPaneKeyOf(entry.paneKey)
      return { worktreeId, terminalHandle: entry.terminalHandle, paneKey }
    }
  }
  // Why last: the lead's pane can be live on the host with no tab here to place it (ORCA-1402).
  for (const lead of args.leads) {
    if (lead.paneKey && lead.worktreeId && args.repoWorktreeIds.has(lead.worktreeId)) {
      const { worktreeId, handle, paneKey } = lead
      return { worktreeId, terminalHandle: handle, paneKey, ...unprovenOf(lead) }
    }
  }
  return args.restoring?.some((paneKey) => worktreeOf(paneKey)) ? 'restoring' : null
}

/** Listed leads this window cannot place: no pane listed, or neither a tab here nor a registered worktree. */
export const unplacedLeadCountOf = (
  leads: readonly TeamLeadListing[],
  worktreeIdOfTab: (tabId: string) => string | null
): number =>
  leads.filter((lead) => {
    const tabId = lead.paneKey ? parsePaneKey(lead.paneKey)?.tabId : null
    // Why: findTeamLeadCaller's last fallback places a paned lead by the worktree it registered from.
    return !tabId || (worktreeIdOfHostTab(tabId, worktreeIdOfTab) === null && !lead.worktreeId)
  }).length

const stringOf = (value: unknown, key: string): string | null => {
  const field = (value as Record<string, unknown>)[key]
  return typeof field === 'string' ? field : null
}

export async function readTeamLeadRoster(target: RuntimeClientTarget): Promise<TeamLeadRoster> {
  const result = await callRuntimeRpc<{ leads?: unknown; restoring?: unknown }>(
    target,
    'game.leads',
    undefined,
    { timeoutMs: TEAM_RPC_TIMEOUT_MS }
  )
  // Why parse: a paired host may run another build.
  const objects = (list: unknown): object[] =>
    Array.isArray(list)
      ? list.filter((one): one is object => typeof one === 'object' && one !== null)
      : []
  return {
    leads: objects(result.leads).flatMap((one) => {
      const handle = stringOf(one, 'handle')
      const paneKey = stringOf(one, 'paneKey')
      const worktreeId = stringOf(one, 'worktreeId')
      const unproven = (one as { unproven?: unknown }).unproven === true
      const project = stringOf(one, 'project')
      const label = stringOf(one, 'label')
      const since = stringOf(one, 'since')
      return handle
        ? [
            {
              handle,
              ...(paneKey ? { paneKey } : {}),
              ...(worktreeId ? { worktreeId } : {}),
              ...(unproven ? { unproven: true as const } : {}),
              ...(project ? { project } : {}),
              ...(label ? { label } : {}),
              ...(since ? { since } : {})
            }
          ]
        : []
    }),
    restoring: objects(result.restoring).flatMap((one) => stringOf(one, 'paneKey') ?? [])
  }
}

export async function readTeamLeads(target: RuntimeClientTarget): Promise<{ handle: string }[]> {
  return (await readTeamLeadRoster(target)).leads
}

/**
 * Polls as the lead's mod does: recordGameMerges skips a merge it already saw only for the same
 * worktreeId and terminalHandle, so any other identity would record each merge twice.
 */
export async function readTeamLeadState(
  target: RuntimeClientTarget,
  caller: TeamLeadCaller,
  options: { fresh?: boolean } = {}
): Promise<OrchestratorGameState | null> {
  const state = await callRuntimeRpc<OrchestratorGameState>(
    target,
    'game.state',
    {
      worktreeId: caller.worktreeId,
      terminalHandle: caller.terminalHandle,
      paneKey: caller.paneKey,
      // Why only when set: the band's every poll stays the call it was.
      ...(options.fresh ? { fresh: true } : {})
    },
    { timeoutMs: TEAM_RPC_TIMEOUT_MS }
  )
  return state?.role === 'lead' ? state : null
}

/** The project's characters XP summed, as `orca game characters` keeps it; null from a host with no list. */
export async function readTeamXp(
  target: RuntimeClientTarget,
  caller: TeamLeadCaller
): Promise<number | null> {
  const result = await callRuntimeRpc<{ characters?: unknown }>(
    target,
    'game.characters',
    { worktreeId: caller.worktreeId, terminalHandle: caller.terminalHandle },
    { timeoutMs: TEAM_RPC_TIMEOUT_MS }
  )
  if (!Array.isArray(result.characters)) {
    return null
  }
  return result.characters.reduce<number>((sum, one: unknown) => {
    const xp = (one as { xp?: unknown } | null)?.xp
    return typeof xp === 'number' && Number.isFinite(xp) && xp > 0 ? sum + xp : sum
  }, 0)
}

/** Every question the lead asked the user, answered too; parsed because a host may run another build. */
export async function readTeamOwnerQuestions(
  target: RuntimeClientTarget,
  caller: TeamLeadCaller
): Promise<GameOwnerQuestion[]> {
  const result = await callRuntimeRpc<{ questions?: unknown }>(
    target,
    'game.ownerQuestions',
    { worktreeId: caller.worktreeId, terminalHandle: caller.terminalHandle, all: true },
    { timeoutMs: TEAM_RPC_TIMEOUT_MS }
  )
  const questions = Array.isArray(result.questions) ? result.questions : []
  return questions.flatMap((raw) => parseGameOwnerQuestion(raw) ?? [])
}

/** The lead's freed members (`orca game history`), oldest first; none from a host with no history. */
export async function readTeamHistory(
  target: RuntimeClientTarget,
  caller: Pick<TeamLeadCaller, 'worktreeId' | 'terminalHandle'>
): Promise<GameHistoryRecord[]> {
  try {
    const result = await callRuntimeRpc<{ records?: unknown }>(
      target,
      'game.history',
      { worktreeId: caller.worktreeId, terminalHandle: caller.terminalHandle },
      { timeoutMs: TEAM_RPC_TIMEOUT_MS }
    )
    const records = Array.isArray(result.records) ? result.records : []
    // Why reversed back: game.history lists newest first; the sidebar reads them as stored.
    return records.flatMap((raw) => parseGameHistoryRecord(raw) ?? []).toReversed()
  } catch (error) {
    if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
      return []
    }
    throw error
  }
}
