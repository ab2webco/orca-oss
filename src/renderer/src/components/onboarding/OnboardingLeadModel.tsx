import React from 'react'
import { translate } from '@/i18n/i18n'
import { LeadTextRow, leadModelField } from '@/components/settings/OrchestratorGameLeadSetting'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import { withOrchestratorGameProjectLead } from '../../../../shared/orchestrator-game-settings-updates'

type GameSettings = Pick<GlobalSettings, 'orchestratorGameProjects'>

/** The project lead's model on this machine: the same override Settings › project › Lead edits. */
export function OnboardingLeadModel({
  repoId,
  settings,
  updateSettings
}: {
  repoId: string
  settings: GameSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const stored = settings.orchestratorGameProjects?.[repoId]?.orchestrator?.model ?? ''
  return (
    <LeadTextRow
      key={stored}
      field={leadModelField()}
      stored={stored}
      description={translate(
        'onboarding.extras.modelText',
        "The model the lead starts with. Empty uses the agent's own default."
      )}
      placeholder={translate(
        'auto.components.settings.OrchestratorGameLeadSetting.notSet',
        'Not set'
      )}
      onCommit={(model) =>
        updateSettings({
          orchestratorGameProjects: withOrchestratorGameProjectLead(
            settings.orchestratorGameProjects,
            repoId,
            'model',
            // Why: only the cap parses to a number; a model is text or cleared.
            typeof model === 'string' ? model : undefined
          )
        })
      }
    />
  )
}
