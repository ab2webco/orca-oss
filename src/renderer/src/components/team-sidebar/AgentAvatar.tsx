import React from 'react'
import { cn } from '@/lib/utils'
import { TeamCardFace } from '@/components/team-panel/TeamCardFace'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import type { TeamScenePortraitSubject } from '@/components/team-scene/team-scene-painter'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'

export type AgentAvatarSize = 20 | 24 | 40

const BOX: Record<AgentAvatarSize, string> = {
  20: 'size-5 rounded-[5px] text-[10px]',
  24: 'size-6 rounded-md text-[11px]',
  40: 'size-10 rounded-md text-sm'
}

/**
 * One face for an agent everywhere: the scene's sprite when a painter is near, its initial when not,
 * and its status mark on the corner (ORCA-1652).
 */
export function AgentAvatar({
  who,
  status,
  size,
  dot = true
}: {
  who: TeamScenePortraitSubject
  status: TeamStatus
  size: AgentAvatarSize
  /** Off for a face that has no status of its own, as the advisor's mark. */
  dot?: boolean
}): React.JSX.Element {
  return (
    <span
      data-agent-avatar={size}
      className={cn(
        'relative grid shrink-0 place-items-center bg-muted font-semibold text-muted-foreground',
        BOX[size]
      )}
    >
      {/* Why an initial under the face: the classic look and the left panel may have no painter. */}
      <span aria-hidden="true">{who.name.slice(0, 1).toUpperCase()}</span>
      <span className="absolute inset-0 grid place-items-center overflow-hidden rounded-[inherit] empty:hidden">
        <TeamCardFace who={who} size={size} />
      </span>
      {dot ? (
        <span
          data-team-row-part="state"
          className="absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full bg-background p-px"
        >
          <TeamStatusMark status={status} />
        </span>
      ) : null}
    </span>
  )
}
