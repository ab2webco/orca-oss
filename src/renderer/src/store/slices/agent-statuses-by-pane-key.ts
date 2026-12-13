// ORCA-1718: our store holds upstream v1.4.304's AcceptedAgentStatuses. Upstream commits writes into
// one shared owner through its store transaction; ours builds a fresh owner per write instead, so an
// older state keeps its own rows and our previous-vs-next comparisons stay meaningful.
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import { AcceptedAgentStatuses } from './agent-status/status-ownership/accepted-agent-statuses'

// Our entry type first, so map reads in our code keep our fields (effort, toolSteps) while the
// ported chat still reaches upstream's projection and session-tab reads on the same value.
export type AgentStatusesByPaneKey = ReadonlyMap<string, AgentStatusEntry> & AcceptedAgentStatuses
export type AgentStatusReplacement = readonly [paneKey: string, entry: AgentStatusEntry | null]

/** Takes ownership of `rows`: the caller must not change the map afterwards. */
export function agentStatusesOwning(rows: Map<string, AgentStatusEntry>): AgentStatusesByPaneKey {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: upstream's owner stores the rows as given and returns them unchanged; its entry type differs from ours only until src/shared re-exports upstream's.
  return new AcceptedAgentStatuses(rows as never) as unknown as AgentStatusesByPaneKey
}

function ownRows(rows: Map<string, unknown>): AgentStatusesByPaneKey {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the loose test overloads pass rows that are not AgentStatusEntry; the owner never reads their fields.
  return agentStatusesOwning(rows as Map<string, AgentStatusEntry>)
}

export const EMPTY_AGENT_STATUSES: AgentStatusesByPaneKey = agentStatusesOwning(new Map())

export function agentStatusesFrom(
  rows:
    | Iterable<readonly [string, AgentStatusEntry]>
    | Readonly<Record<string, AgentStatusEntry>>
    | null
    | undefined
): AgentStatusesByPaneKey
// Test stores that hold partial rows keep their own row type.
export function agentStatusesFrom<V>(
  rows: Iterable<readonly [string, V]> | Readonly<Record<string, V>>
): ReadonlyMap<string, V> & AcceptedAgentStatuses
export function agentStatusesFrom(
  rows: Iterable<readonly [string, unknown]> | Readonly<Record<string, unknown>> | null | undefined
): ReadonlyMap<string, unknown> {
  if (!rows) {
    return agentStatusesOwning(new Map())
  }
  return ownRows(new Map(Symbol.iterator in rows ? rows : Object.entries(rows)))
}

/** Applies each replacement (null removes the row); returns `current` itself when nothing changes. */
export function replaceAgentStatuses(
  current: AgentStatusesByPaneKey,
  replacements: Iterable<AgentStatusReplacement>
): AgentStatusesByPaneKey
export function replaceAgentStatuses<V>(
  current: ReadonlyMap<string, V>,
  replacements: Iterable<readonly [string, V | null]>
): ReadonlyMap<string, V> & AcceptedAgentStatuses
export function replaceAgentStatuses(
  current: ReadonlyMap<string, unknown>,
  replacements: Iterable<readonly [string, unknown]>
): ReadonlyMap<string, unknown> {
  let next: Map<string, unknown> | null = null
  for (const [paneKey, entry] of replacements) {
    const prior = (next ?? current).get(paneKey)
    if (entry === null ? prior === undefined : prior === entry) {
      continue
    }
    next ??= new Map(current)
    if (entry === null) {
      next.delete(paneKey)
    } else {
      next.set(paneKey, entry)
    }
  }
  return next ? ownRows(next) : current
}

/** Drops every row whose pane key matches; returns `current` itself when none does. */
export function omitAgentStatuses(
  current: AgentStatusesByPaneKey,
  shouldOmit: (paneKey: string) => boolean
): AgentStatusesByPaneKey {
  // Null-tolerant like the purge omitters: some worktree-isolation test stores leave this slice out.
  if (!current) {
    return current
  }
  const removals: AgentStatusReplacement[] = []
  for (const paneKey of current.keys()) {
    if (shouldOmit(paneKey)) {
      removals.push([paneKey, null])
    }
  }
  return removals.length > 0 ? replaceAgentStatuses(current, removals) : current
}

/** The rows as a plain object, for IPC, persistence and logs, which cannot carry a Map. */
export function agentStatusRecord<V = AgentStatusEntry>(
  statuses: ReadonlyMap<string, V>
): Record<string, V> {
  return Object.fromEntries(statuses)
}
