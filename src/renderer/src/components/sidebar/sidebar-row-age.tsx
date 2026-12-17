import React from 'react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { teamAgeLabel, teamAgeText } from '@/components/team-panel/team-card-text'
import {
  AGENT_STATUS_STALE_AFTER_MS,
  type AgentStatusEntry
} from '../../../../shared/agent-status-types'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'

/**
 * When a working agent last sent news, once that is older than the stale window; null otherwise.
 * Why: a row kept saying "working · 2 h" for an agent silent for hours (ORCA-1783, fase 6 §5 rule 3).
 */
export function agentNoNewsSince(
  entry: Pick<AgentStatusEntry, 'state' | 'updatedAt'> | null | undefined,
  now: number
): number | null {
  if (!entry || entry.state !== 'working' || !Number.isFinite(entry.updatedAt)) {
    return null
  }
  return now - entry.updatedAt > AGENT_STATUS_STALE_AFTER_MS ? entry.updatedAt : null
}

/** A working mark beside "No news" would contradict it, so the row's mark reads idle until news comes. */
export function quietRowStatus(status: TeamStatus, noNewsSince: number | null): TeamStatus {
  return noNewsSince !== null && status === 'working' ? 'idle' : status
}

export function noNewsText(noNewsSince: number, now: number): string {
  return translate('sidebar.row.noNews', 'No news · {{age}}', {
    age: teamAgeText(noNewsSince, now)
  })
}

/** A row's age: time in its state, or, for a working agent silent past the stale window, how long it has said nothing. */
export function SidebarRowAge({
  since,
  noNewsSince,
  now,
  className
}: {
  since: number | null
  noNewsSince: number | null
  now: number
  className?: string
}): React.JSX.Element {
  if (noNewsSince !== null) {
    const label = translate('sidebar.row.noNewsLabel', 'No news for {{age}}', {
      age: teamAgeText(noNewsSince, now)
    })
    return (
      <span
        data-team-row-part="age"
        data-no-news=""
        title={label}
        aria-label={label}
        className={cn('shrink-0 text-[11px] tabular-nums text-status-warning', className)}
      >
        {noNewsText(noNewsSince, now)}
      </span>
    )
  }
  const ageLabel = since !== null ? teamAgeLabel(since, now) : undefined
  return (
    <span
      data-team-row-part="age"
      title={ageLabel}
      aria-label={ageLabel}
      className={cn('shrink-0 text-[11px] tabular-nums text-muted-foreground', className)}
    >
      {since !== null ? teamAgeText(since, now) : null}
    </span>
  )
}
