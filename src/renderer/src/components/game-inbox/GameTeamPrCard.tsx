import React from 'react'
import { statusToneTextClass } from '@/components/status-tone'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { TeamPrRow } from '../../../../shared/team-panel-model-types'
import { teamStatusTone } from '@/components/team-panel/team-card-text'
import { teamPrReasonText } from '@/components/team-panel/team-panel-prs-tab'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'

/** A member's PR in its post, like upstream's thread card: repo, number, title, size and where it stands. */
export function GameTeamPrCard({ row }: { row: TeamPrRow }): React.JSX.Element {
  const tone = teamStatusTone(row.status)
  return (
    <a
      data-team-pr-card={row.label}
      href={row.url}
      target="_blank"
      rel="noreferrer"
      className="block max-w-full space-y-1 rounded-md border border-border px-3 py-2 hover:bg-accent"
    >
      <span className="flex min-w-0 items-center gap-2 text-xs">
        <code className="flex-none font-mono">{row.label}</code>
        {row.repo ? (
          <span className="min-w-0 truncate font-mono text-muted-foreground">{row.repo}</span>
        ) : null}
        <span
          className={cn('ml-auto inline-flex flex-none items-center gap-1.5 text-[11.5px]', {
            [statusToneTextClass(tone)]: row.status !== 'idle',
            'text-muted-foreground': row.status === 'idle'
          })}
        >
          <TeamStatusMark status={row.status} />
          {teamPrReasonText(row.reason)}
        </span>
      </span>
      <span className="line-clamp-2 text-[13px] break-words">{row.title}</span>
      {row.diff ? (
        <span className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
          <span className="text-[color:var(--git-decoration-added)]">+{row.diff.additions}</span>
          <span className="text-[color:var(--git-decoration-deleted)]">−{row.diff.deletions}</span>
          <span>
            {translate('auto.components.game-inbox.GameTeamPrCard.files', '{{count}} files', {
              count: row.diff.files
            })}
          </span>
        </span>
      ) : null}
    </a>
  )
}
