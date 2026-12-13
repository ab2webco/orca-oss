import React from 'react'
import { BookmarkCheck } from 'lucide-react'
import type { GameTeamPost } from '../../../../shared/orchestrator-game-team-thread'
import { formatUiRelativeTimeFromDate } from '@/i18n/relative-time-format'
import { translate } from '@/i18n/i18n'
import { Badge } from '@/components/ui/badge'

/** What Orca kept from a member's outcome, on that member's line, like upstream's "saved to memory". */
export function GameTeamMemoryChip({
  post,
  face,
  name
}: {
  post: GameTeamPost
  face: React.ReactNode
  name: string
}): React.JSX.Element {
  const count = post.lesson?.count ?? 1
  return (
    <div
      data-testid={`game-team-post-${post.id}`}
      data-team-post-kind={post.kind}
      className="flex gap-2.5 px-4 py-1.5 text-xs text-muted-foreground"
    >
      {face}
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="shrink-0 text-[13px] font-medium text-foreground">{name}</span>
          <Badge variant="outline" className="font-normal text-muted-foreground">
            <BookmarkCheck aria-hidden />
            {translate('auto.components.game-inbox.GameTeamMemoryChip.saved', 'Saved to memory')}
          </Badge>
          <span className="ml-auto shrink-0">{formatUiRelativeTimeFromDate(post.at)}</span>
        </div>
        <p className="line-clamp-2 break-words" title={post.body}>
          {post.body}
          {count > 1 ? (
            <span>
              {' · '}
              {translate(
                'auto.components.game-inbox.GameTeamMemoryChip.seen',
                'seen {{count}} times',
                { count }
              )}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  )
}
