import React from 'react'
import { ChevronRight, CircleHelp, GitMerge } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'

const LINK =
  'mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-worktree-sidebar-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

function HomeLink({
  icon,
  title,
  count,
  attention,
  onOpen,
  ...data
}: {
  icon: React.ReactNode
  title: string
  count: number
  attention: boolean
  onOpen: () => void
} & Record<`data-${string}`, string>): React.JSX.Element {
  return (
    <button type="button" {...data} onClick={onOpen} className={LINK}>
      {icon}
      <span
        className={cn('truncate font-medium', attention ? 'text-destructive' : 'text-foreground')}
      >
        {title}
      </span>
      <span className="tabular-nums text-muted-foreground">{count}</span>
      <ChevronRight className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** While the lead's Home shows the questions, the left points at them instead of repeating them. */
export function TeamSidebarNeedsYouLink({
  count,
  onOpen
}: {
  count: number
  onOpen: () => void
}): React.JSX.Element | null {
  if (count === 0) {
    return null
  }
  return (
    <div className="pt-2">
      <HomeLink
        data-team-sidebar-needs-you-link=""
        icon={<CircleHelp className="size-3.5 shrink-0 text-destructive" />}
        title={translate('auto.components.game-inbox.GameOwnerQuestionCard.needsYou', 'Needs you')}
        count={count}
        attention
        onOpen={onOpen}
      />
    </div>
  )
}

/** The merge queue lives on the lead's Home; the left keeps its count and the way there. */
export function TeamSidebarQueueLink({
  count,
  onOpen
}: {
  count: number
  onOpen: () => void
}): React.JSX.Element | null {
  if (count === 0) {
    return null
  }
  return (
    <div className="pt-1">
      <HomeLink
        data-team-sidebar-queue-link=""
        icon={<GitMerge className="size-3.5 shrink-0 text-muted-foreground" />}
        title={translate('teamSidebar.queue.title', 'Merge queue')}
        count={count}
        attention={false}
        onOpen={onOpen}
      />
    </div>
  )
}
