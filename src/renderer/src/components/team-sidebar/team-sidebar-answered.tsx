import React from 'react'
import { ChevronRight } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { TeamInboxAnsweredRows } from '@/components/team-panel/team-panel-inbox-items'

type AnsweredRowsProps = React.ComponentProps<typeof TeamInboxAnsweredRows>

/** What the person or the lead already answered, folded at the end of Needs you (ORCA-1652). */
export function TeamSidebarAnswered(props: AnsweredRowsProps): React.JSX.Element | null {
  const count = props.agents.length + props.yours.length + props.lead.length
  if (count === 0) {
    return null
  }
  return (
    <Collapsible data-agent-home-answered="" className="group/answered px-3 pt-2">
      <CollapsibleTrigger className="flex w-full items-center gap-1 rounded-sm py-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 transition-transform motion-reduce:transition-none group-data-[state=open]/answered:rotate-90"
        />
        {translate('teamPanel.inbox.answered', 'Answered')}
        <span className="tabular-nums">{count}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <TeamInboxAnsweredRows {...props} />
      </CollapsibleContent>
    </Collapsible>
  )
}
