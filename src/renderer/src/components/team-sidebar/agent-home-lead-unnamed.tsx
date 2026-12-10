import React from 'react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useTeamLeadPrompt } from '@/components/team-panel/use-team-lead-prompt'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'

/** An unnamed lead's way to its setup, which asks the name, under its Home header (ORCA-1304). */
export function AgentHomeLeadUnnamed({
  lead
}: {
  lead: Pick<TeamLeadCard, 'isNameDefault'>
}): React.JSX.Element | null {
  const sendToLead = useTeamLeadPrompt()
  if (!lead.isNameDefault || !sendToLead) {
    return null
  }
  const setupLabel = translate('teamPanel.lead.nameSetup', 'Name your lead')
  return (
    <div
      data-team-lead-unnamed=""
      className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-2 text-xs text-muted-foreground"
    >
      <span className="min-w-0 flex-1 basis-32">
        {translate('teamPanel.lead.unnamed', 'Your lead has no name yet. The setup asks for it.')}
      </span>
      <Button
        variant="secondary"
        size="xs"
        className="shrink-0"
        onClick={() => void sendToLead('setup', '/orca-game:setup', setupLabel)}
      >
        {setupLabel}
      </Button>
    </div>
  )
}
