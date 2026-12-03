import { translate } from '@/i18n/i18n'
import type { GameStaleSource } from '../../../../shared/orchestrator-game-state'

const labelOf = (source: GameStaleSource): string => {
  switch (source) {
    case 'review':
      return translate('teamPanel.state.stale.review', 'PR and CI')
    case 'workItem':
      return translate('teamPanel.state.stale.workItem', 'ticket')
    case 'project':
      return translate('teamPanel.state.stale.project', 'project PRs and tickets')
    case 'members':
      return translate('teamPanel.state.stale.members', "members' PRs and tickets")
  }
}

/** Names what the team shows from an earlier read, while Orca itself still answers (ORCA-708). */
export function TeamStaleNotice({
  sources
}: {
  sources: readonly GameStaleSource[] | undefined
}): React.JSX.Element | null {
  if (!sources?.length) {
    return null
  }
  return (
    <p role="status" className="px-3 py-1.5 text-xs text-muted-foreground">
      {translate(
        'teamPanel.state.stale.text',
        'Showing the last known {{sources}}: the source did not answer in time.',
        { sources: sources.map(labelOf).join(', ') }
      )}
    </p>
  )
}
