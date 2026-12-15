/** What kind of Team thread post a member's mail is, and what it carries (ORCA-1702, ORCA-1754). */
import type { GameInboxMail } from './orchestrator-game-inbox'
import { gameTeamMailAsks } from './orchestrator-game-team-ask'
import type { GameTeamPostKind } from './orchestrator-game-team-thread'

export const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null

export function prsOf(payload: Record<string, unknown>): string[] {
  const envelope = payload.envelope
  const artifacts =
    typeof envelope === 'object' && envelope !== null
      ? (envelope as Record<string, unknown>).artifacts
      : undefined
  return Array.isArray(artifacts)
    ? artifacts.flatMap((one: unknown) => {
        const artifact = (one ?? {}) as Record<string, unknown>
        const ref = textOf(artifact.ref)
        return artifact.kind === 'pr' && ref ? [ref] : []
      })
    : []
}

export function summaryOf(payload: Record<string, unknown>): string | null {
  const envelope = payload.envelope
  return typeof envelope === 'object' && envelope !== null
    ? textOf((envelope as Record<string, unknown>).summary)
    : null
}

// Why: these come from Orca itself (setup, silence, deadlines), not from what the member said.
export const isRuntimeNotice = (row: GameInboxMail, payload: Record<string, unknown>): boolean =>
  row.from_handle.startsWith('task:') ||
  (row.type === 'status' && (payload.reason !== undefined || payload.setupState !== undefined))

export const optionsOf = (payload: Record<string, unknown>): string[] =>
  Array.isArray(payload.options)
    ? payload.options.filter((one): one is string => typeof one === 'string' && one.trim() !== '')
    : []

export function memberKindOf(
  type: string,
  subject: string,
  notice: boolean,
  body = '',
  options: readonly string[] = []
): GameTeamPostKind {
  if (notice || type === 'heartbeat') {
    return 'system'
  }
  // Why: an escalation that only acknowledges ("no, thanks") asks nothing; no badge, no reply (ORCA-1754).
  if (type === 'escalation' && !gameTeamMailAsks({ kind: type, subject, body, options })) {
    return subject.trim().toLowerCase() === 'report' ? 'report' : 'note'
  }
  switch (type) {
    case 'worker_done':
      return 'report'
    case 'merge_ready':
      return 'ready'
    case 'question':
    case 'decision_gate':
      return 'question'
    case 'dispatch':
      return 'started'
    case 'escalation':
      // Why: the brief tells a member whose worker_done Orca refused to resend it as an escalation `report`.
      return subject.trim().toLowerCase() === 'report' ? 'report' : 'blocked'
    default:
      return 'note'
  }
}
