import React from 'react'
import { ChevronDown } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'

/** The scene's compact height on the lead's Home: the lead's own floor, as floor 1 sits at the bottom. */
export const AGENT_HOME_SCENE_HEIGHT = 120

/** Opens the scene band to its full height and back; it starts compact so Home reads first. */
export function AgentHomeSceneToggle({
  expanded,
  onToggle
}: {
  expanded: boolean
  onToggle: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-agent-home-scene-toggle=""
      aria-expanded={expanded}
      onClick={onToggle}
      className="flex shrink-0 items-center gap-1 px-3 py-1 text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      {expanded
        ? translate('teamSidebar.agent.sceneLess', 'Show less of the office')
        : translate('teamSidebar.agent.sceneMore', 'Show the whole office')}
      <ChevronDown className={cn('size-3 transition-transform', expanded && 'rotate-180')} />
    </button>
  )
}
