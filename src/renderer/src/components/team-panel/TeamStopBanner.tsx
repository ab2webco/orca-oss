import { useState } from 'react'
import { Pause } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

export function TeamStopBanner({
  stopped,
  onResume,
  leadName = null
}: {
  stopped: NonNullable<TeamPanelGameModel['stopped']>
  onResume: (() => Promise<void>) | null
  /** Names who set it when the host says only `lead`. */
  leadName?: string | null
}): React.JSX.Element {
  const [resuming, setResuming] = useState(false)
  const resume = (): void => {
    if (!onResume) {
      return
    }
    setResuming(true)
    void onResume().finally(() => setResuming(false))
  }
  const by = stopped.by === 'lead' && leadName ? leadName : stopped.by
  const holds = by
    ? translate(
        'teamPanel.stopped.holdsBy',
        'New launches, waves and pushes wait until you resume · set by {{by}}',
        { by }
      )
    : translate('teamPanel.stopped.holds', 'New launches, waves and pushes wait until you resume')
  // Why neutral: a STOP is a hold the person or the lead chose, not a failure (ORCA-1652).
  return (
    <div data-team-stop="" className="flex flex-wrap items-start gap-x-2 gap-y-1 px-3 py-1.5">
      <Pause aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-[8rem] flex-1 basis-0 flex-col">
        <p className="break-words text-xs font-medium text-foreground">
          {(stopped.membersRunning ?? 0) > 0
            ? translate('teamPanel.stopped.paused', 'Launches and pushes paused')
            : translate('teamPanel.stopped.launchesPaused', 'Launches paused')}
        </p>
        <p className="line-clamp-2 break-words text-[11px] text-muted-foreground">{holds}</p>
      </div>
      {onResume ? (
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-team-stop-resume=""
          className="ml-auto shrink-0"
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
