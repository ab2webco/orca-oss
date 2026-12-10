import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

export function TeamStopBanner({
  stopped,
  onResume
}: {
  stopped: NonNullable<TeamPanelGameModel['stopped']>
  onResume: (() => Promise<void>) | null
}): React.JSX.Element {
  const [resuming, setResuming] = useState(false)
  const resume = (): void => {
    if (!onResume) {
      return
    }
    setResuming(true)
    void onResume().finally(() => setResuming(false))
  }
  return (
    <div data-team-stop="" className="flex items-center gap-2 px-3 py-1.5">
      <p className="min-w-0 flex-1 truncate text-xs font-medium text-status-attention">
        {(stopped.membersRunning ?? 0) > 0
          ? translate('teamPanel.stopped.paused', 'Launches and pushes paused')
          : stopped.by
            ? translate('teamPanel.stopped.by', 'Stopped by {{by}}', { by: stopped.by })
            : translate('teamPanel.stopped.plain', 'Stopped')}
      </p>
      {onResume ? (
        <Button
          type="button"
          variant="secondary"
          size="xs"
          data-team-stop-resume=""
          className="shrink-0"
          disabled={resuming}
          title={translate(
            'teamPanel.stopped.resumeHint',
            'Lets launches, waves and pushes run again; queued starts begin'
          )}
          onClick={resume}
        >
          {translate('teamPanel.stopped.resume', 'Resume')}
        </Button>
      ) : null}
    </div>
  )
}
