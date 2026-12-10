import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useStartTeam } from './use-start-team'

/** For a project where no lead runs yet: start the lead, or set the project up first (ORCA-1304). */
export function TeamFirstRunHint(): React.JSX.Element {
  const start = useStartTeam()
  return (
    <div
      data-team-first-run=""
      className="flex flex-col gap-2 border-b border-border px-3 py-2.5 text-xs"
    >
      <p className="font-medium text-foreground">
        {translate('teamPanel.firstRun.title', 'Start a team')}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="xs" disabled={!start} onClick={() => start?.('lead')}>
          {translate('teamPanel.firstRun.startLead', 'Start the lead')}
        </Button>
        <Button size="xs" variant="outline" disabled={!start} onClick={() => start?.('setup')}>
          {translate('teamPanel.firstRun.setUp', 'Set up the project')}
        </Button>
      </div>
    </div>
  )
}
