import React from 'react'
import { ChevronRight, CircleHelp, GitMerge } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'

export const LINK =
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

/**
 * The person's questions on the left as one line, `1 needs you · <first question>`, that opens Bandeja,
 * their one home; Bandeja open, the line goes (ORCA-1652).
 */
export function TeamSidebarNeedsYouLine({
  questions,
  elsewhere = false,
  onOpen
}: {
  questions: readonly { question: string }[]
  /** The questions are other projects', so the line says so and opens All teams (ORCA-1783). */
  elsewhere?: boolean
  onOpen: () => void
}): React.JSX.Element | null {
  if (questions.length === 0) {
    return null
  }
  const count = elsewhere
    ? questions.length === 1
      ? translate('teamSidebar.agent.needsYouElsewhereOne', '1 needs you in another project')
      : translate(
          'teamSidebar.agent.needsYouElsewhereMany',
          '{{count}} need you in other projects',
          {
            count: questions.length
          }
        )
    : questions.length === 1
      ? translate('teamSidebar.agent.needsYouOne', '1 needs you')
      : translate('teamSidebar.agent.needsYouMany', '{{count}} need you', {
          count: questions.length
        })
  return (
    <div className="px-2 pt-2">
      {/* Why w-full: a button sizes to its text, and the question must truncate inside the panel. */}
      <button
        type="button"
        data-team-sidebar-needs-you-line={elsewhere ? 'elsewhere' : ''}
        onClick={onOpen}
        title={questions[0].question}
        className={cn(LINK, 'mx-0 w-full')}
      >
        <CircleHelp className="size-3.5 shrink-0 text-destructive" />
        <span className="shrink-0 font-medium text-destructive">{count}</span>
        <span className="min-w-0 truncate text-muted-foreground">· {questions[0].question}</span>
        <ChevronRight className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
      </button>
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
