import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type { TeamAdvisorRow } from '../../../../shared/team-panel-model-types'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '../team-scene/team-scene-hit'
import { TeamAdvisorLine } from './TeamAdvisorLine'
import { TeamCardFace } from './TeamCardFace'

/** Why here: core names its advisor only in the files core-vendor-adapters.txt lists. */
export const teamAdvisorSourceText = (): string => translate('teamPanel.advisor.source', 'Jev')

// Why no model line: V28's row has none, and Jev's sentence already names the model it chose.
export function AdvisorCardRow({
  advisor,
  showName
}: {
  advisor: TeamAdvisorRow
  showName: boolean
}): React.JSX.Element {
  const name = translate('teamPanel.advisor.name', 'Wizard')
  const { lit, rowProps } = useTeamSceneHoverRow('advisor')
  return (
    <article
      data-team-card="advisor"
      {...rowProps}
      className={cn(
        'flex items-start gap-2.5 border-b border-border px-3 py-2',
        lit && TEAM_ROW_LIT_CLASS
      )}
    >
      {showName ? (
        <TeamCardFace who={{ role: 'advisor', key: 'advisor', characterKey: null, name }} />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2 whitespace-nowrap">
          {showName ? <span className="truncate text-[13px] font-medium">{name}</span> : null}
          <code className="font-mono text-[11.5px] text-muted-foreground">
            {translate('teamPanel.advisor.label', 'Advisor')}
          </code>
          <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">
            {teamAdvisorSourceText()}
          </span>
        </span>
        {/* Why it wraps: on a narrow stage the line has no bubble, so the card shows it (ORCA-1139). */}
        {advisor.line ? <TeamAdvisorLine line={advisor.line} /> : null}
      </span>
    </article>
  )
}
