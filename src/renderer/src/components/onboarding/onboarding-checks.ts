import type { LeadAccountStart } from '@/components/team-sidebar/team-lead-account-start'

export type OnboardingFailReason =
  | 'no-project'
  | 'no-workspace'
  | 'signed-out'
  | 'limited'
  | 'no-usable-account'
  | 'tracker-signed-out'
  | 'lead-did-not-start'
  | 'no-git'
  | 'no-agent'
  | 'no-claude'

/**
 * One live requirement of the first run (ORCA-1652). `unknown` is a read that failed: it is never
 * shown as green, and `todo` is an action the person has yet to take.
 */
export type OnboardingCheck =
  | { kind: 'checking' }
  | { kind: 'ok'; detail: string | null }
  | { kind: 'fail'; reason: OnboardingFailReason }
  | { kind: 'unknown' }
  | { kind: 'todo' }

// Why 60 s: a lead's Claude opens and registers within seconds; a minute without it is a failure to show.
export const LEAD_START_TIMEOUT_MS = 60_000

export function projectCheckOf(args: {
  repoCount: number
  activeWorktreeId: string | null
}): OnboardingCheck {
  if (args.repoCount === 0) {
    return { kind: 'fail', reason: 'no-project' }
  }
  return args.activeWorktreeId
    ? { kind: 'ok', detail: null }
    : { kind: 'fail', reason: 'no-workspace' }
}

export function accountCheckOf(start: LeadAccountStart | 'unreadable'): OnboardingCheck {
  if (start === 'unreadable') {
    return { kind: 'unknown' }
  }
  switch (start.kind) {
    case 'direct':
      return start.known ? { kind: 'ok', detail: start.accountId } : { kind: 'checking' }
    case 'blocked':
      return { kind: 'fail', reason: start.reason }
    case 'pick':
      return start.rows.some((row) => row.disabled === null)
        ? { kind: 'ok', detail: start.preselectedId }
        : { kind: 'fail', reason: 'no-usable-account' }
  }
}

export type TrackerConnection = 'connected' | 'disconnected' | 'checking' | 'unknown'

/** No tracker is a pass: the lead then works from the repo's own tickets or from what it is told. */
export function trackerCheckOf(args: {
  provider: string | null
  connection: TrackerConnection
}): OnboardingCheck {
  if (!args.provider) {
    return { kind: 'ok', detail: 'none' }
  }
  switch (args.connection) {
    case 'connected':
      return { kind: 'ok', detail: args.provider }
    case 'disconnected':
      return { kind: 'fail', reason: 'tracker-signed-out' }
    case 'checking':
      return { kind: 'checking' }
    case 'unknown':
      return { kind: 'unknown' }
  }
}

export function leadCheckOf(args: {
  hasLead: boolean
  hasWorkspace: boolean
  startedAt: number | null
  now: number
  /** The host the project's lead already runs on, when it is not this workspace's (ORCA-1783). */
  leadElsewhere?: string | null
  /** A host that may run the project's lead did not answer, so no second lead is started. */
  leadUnread?: boolean
}): OnboardingCheck {
  if (args.hasLead) {
    return { kind: 'ok', detail: null }
  }
  if (args.leadElsewhere) {
    return { kind: 'ok', detail: args.leadElsewhere }
  }
  if (args.leadUnread) {
    return { kind: 'unknown' }
  }
  if (!args.hasWorkspace) {
    return { kind: 'fail', reason: 'no-workspace' }
  }
  if (args.startedAt === null) {
    return { kind: 'todo' }
  }
  return args.now - args.startedAt <= LEAD_START_TIMEOUT_MS
    ? { kind: 'checking' }
    : { kind: 'fail', reason: 'lead-did-not-start' }
}

export function onboardingReady(checks: readonly OnboardingCheck[]): boolean {
  return checks.every((check) => check.kind === 'ok')
}
