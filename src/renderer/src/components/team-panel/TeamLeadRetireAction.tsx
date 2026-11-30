import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'
import { retireTeamLead, teamLeadRetireFailureOf } from './team-lead-retire'
import { refreshTeamPanelModel, useTeamPanelTarget } from './use-team-panel-model'

/** The lead card's Retire, only while Orca cannot show the lead's agent running (ORCA-1479). */
export function TeamLeadRetireAction({
  lead
}: {
  lead: Pick<TeamLeadCard, 'name' | 'terminalHandle' | 'unproven'>
}): React.JSX.Element | null {
  const target = useTeamPanelTarget()
  const [confirming, setConfirming] = useState(false)
  // Why the host, not the lead's pane: the lead it retires is the one that pane no longer answers for.
  if (!lead.unproven || !lead.terminalHandle || !target) {
    return null
  }
  const handle = lead.terminalHandle
  const label = translate('teamPanel.lead.retire', 'Retire')
  return (
    <div
      data-team-lead-retire=""
      className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-2 text-xs text-muted-foreground"
    >
      <span className="min-w-0 flex-[1_1_140px] break-words">
        {confirming
          ? translate(
              'teamPanel.lead.retireConfirm',
              'Retire {{name}}? Orca forgets it and its kept conversation; its members stay.',
              { name: lead.name }
            )
          : translate(
              'teamPanel.lead.unproven',
              'Orca cannot see this lead running. Retire it if it is gone.'
            )}
      </span>
      {confirming ? (
        <>
          <Button
            data-team-lead-retire-confirm=""
            variant="destructive"
            size="xs"
            onClick={() => {
              setConfirming(false)
              void retireTeamLead(target, { lead: handle }).then((answer) => {
                const failure = teamLeadRetireFailureOf(answer)
                if (failure) {
                  toast.error(failure)
                }
                refreshTeamPanelModel()
              })
            }}
          >
            {label}
          </Button>
          <Button variant="ghost" size="xs" onClick={() => setConfirming(false)}>
            {translate('teamPanel.card.removeCancel', 'Cancel')}
          </Button>
        </>
      ) : (
        <Button variant="secondary" size="xs" onClick={() => setConfirming(true)}>
          {label}
        </Button>
      )}
    </div>
  )
}
