import type { GameLeadEntry } from './orchestrator-game-lead-directory'
import type { GameLeadRecord } from './orchestrator-game-lead-roster'
import { UNPLACED_PROJECT } from './orchestrator-game-lead-conversation'
import type { GameLeadsDeps } from './orchestrator-game-lead-types'

/** A lead's name, handle, pane key or project, or a worktree whose project's kept lead goes. */
export type GameLeadRetireKey = { lead: string } | { worktreeId: string }

export type GameLeadRetirement =
  | {
      retired: true
      project: string | null
      label: string | null
      handle: string | null
      paneKey: string | null
    }
  | { retired: false; reason: 'not_found' | 'restoring' }
  /** `handle` is the live pane its agent or kept conversation runs in. */
  | { retired: false; reason: 'running'; handle: string }
  | { retired: false; reason: 'ambiguous'; matches: { project: string; label: string }[] }

/** One project's lead as the directory and the roster know it, live or not. */
export type GameLeadRetireCandidate = {
  projectKey: string
  project: string
  label: string
  handle: string | null
  paneKey: string | null
}

export function gameLeadRetireCandidatesOf(
  entries: readonly GameLeadEntry[],
  records: readonly GameLeadRecord[],
  deps: Pick<GameLeadsDeps, 'paneOf'>
): GameLeadRetireCandidate[] {
  const byProject = new Map<string, GameLeadRetireCandidate>()
  for (const one of records) {
    const { projectKey, project, label, paneKey } = one
    byProject.set(projectKey, { projectKey, project, label, handle: null, paneKey })
  }
  for (const one of entries) {
    const record = byProject.get(one.projectKey)
    byProject.set(one.projectKey, {
      projectKey: one.projectKey,
      project: one.project,
      label: one.label,
      handle: one.handle,
      paneKey: deps.paneOf?.(one.handle) ?? record?.paneKey ?? null
    })
  }
  return [...byProject.values()]
}

export const gameLeadsNamed = (
  candidates: readonly GameLeadRetireCandidate[],
  name: string
): GameLeadRetireCandidate[] =>
  candidates.filter((one) =>
    [one.handle, one.paneKey, one.label, one.project].some((field) => field === name)
  )

/** The one project a key names, or why it names none; a worktree names its project's kept lead. */
export async function gameLeadRetireTargetOf(
  all: readonly GameLeadRetireCandidate[],
  key: GameLeadRetireKey,
  deps: Pick<GameLeadsDeps, 'projectOf'>
): Promise<{ projectKey: string; one: GameLeadRetireCandidate | null } | GameLeadRetirement> {
  const named = 'lead' in key ? gameLeadsNamed(all, key.lead) : null
  if (named && named.length > 1) {
    const matches = named.map(({ project, label }) => ({ project, label }))
    return { retired: false, reason: 'ambiguous', matches }
  }
  const projectKey =
    'lead' in key
      ? named?.[0]?.projectKey
      : (await deps.projectOf({ worktreeId: key.worktreeId })).key
  if (!projectKey || projectKey === UNPLACED_PROJECT) {
    return { retired: false, reason: 'not_found' }
  }
  return { projectKey, one: all.find((one) => one.projectKey === projectKey) ?? null }
}

/**
 * Refuses while the lead's agent is proven to run in its pane, or its kept conversation in any live
 * pane. Why proven: an SSH pane whose relay is down cannot be read, and that is the lead to retire.
 */
export async function retireGameLead(
  deps: Pick<GameLeadsDeps, 'isLive' | 'paneState' | 'sessions' | 'panesOfConversation'>,
  projectKey: string,
  one: GameLeadRetireCandidate | null,
  forget: () => Promise<void>
): Promise<GameLeadRetirement> {
  const stored = (await deps.sessions?.read(projectKey).catch(() => null)) ?? null
  if (!one && !stored) {
    return { retired: false, reason: 'not_found' }
  }
  const handle = one?.handle ?? null
  const paneState = handle && deps.isLive(handle) ? await deps.paneState?.(handle) : null
  const runs =
    handle && paneState === 'running'
      ? [handle]
      : stored
        ? ((await deps.panesOfConversation?.(stored).catch(() => [])) ?? [])
        : []
  if (runs[0]) {
    return { retired: false, reason: 'running', handle: runs[0] }
  }
  await forget()
  await deps.sessions?.clear(projectKey).catch(() => undefined)
  return {
    retired: true,
    project: one?.project ?? null,
    label: one?.label ?? null,
    handle,
    paneKey: one?.paneKey ?? null
  }
}
