import type { GlobalSettings } from '../../../../shared/global-settings-types'
import {
  resolveOrchestratorGameLead,
  type OrchestratorGameLayer
} from '../../../../shared/orchestrator-game-config'
import { gameLeadSourceOf } from '../../../../shared/orchestrator-game-lead-source'
import {
  GAME_LEAD_CAP_MAX,
  type OrchestratorGameLead
} from '../../../../shared/orchestrator-game-lead'
import { withOrchestratorGameProjectLead } from '../../../../shared/orchestrator-game-settings-updates'
import { SettingsSubsectionHeader } from './SettingsFormControls'
import {
  orchestratorGameModeLabels,
  orchestratorGameSourceLabel
} from './orchestrator-game-setting-labels'
import { translate } from '@/i18n/i18n'
import { InheritableSegmentedRow } from './InheritableSettingRow'
import { useGameHostProfile } from './use-game-host-profile'
import { LeadCompactionLimitRows } from './OrchestratorGameLeadLimitRows'
import { LeadTextRow, type LeadField } from './OrchestratorGameLeadTextRow'

export { LeadTextRow } from './OrchestratorGameLeadTextRow'

type GameSettings = Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>
type LeadTextKey = Exclude<LeadField['key'], 'compactionLimit'>
type LeadTextField = LeadField & { key: LeadTextKey }

/** The lead's name, which the Names section shows beside the members' (ORCA-1304). */
export const leadNameField = (): LeadTextField => ({
  key: 'label',
  label: translate('auto.components.settings.OrchestratorGameLeadSetting.label', 'Lead name'),
  invalid: translate(
    'auto.components.settings.OrchestratorGameLeadSetting.labelInvalid',
    'Use 1 to 32 characters.'
  )
})

/** The lead's model, which onboarding's Customize edits too (ORCA-1652). */
export const leadModelField = (): LeadTextField => ({
  key: 'model',
  label: translate('auto.components.settings.OrchestratorGameLeadSetting.model', 'Model'),
  invalid: translate(
    'auto.components.settings.OrchestratorGameLeadSetting.modelInvalid',
    'Use a model id like opus.'
  )
})

const fields = (): LeadTextField[] => [
  {
    key: 'cap',
    label: translate('auto.components.settings.OrchestratorGameLeadSetting.cap', 'Member cap'),
    invalid: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.capInvalid',
      'Enter a whole number from 1 to {{value0}}.',
      { value0: GAME_LEAD_CAP_MAX }
    )
  },
  {
    key: 'agent',
    label: translate('auto.components.settings.OrchestratorGameLeadSetting.agent', 'Agent'),
    invalid: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.agentInvalid',
      'Use an agent id like claude or codex.'
    )
  },
  leadModelField(),
  {
    key: 'effort',
    label: translate('auto.components.settings.OrchestratorGameLeadSetting.effort', 'Effort'),
    invalid: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.effortInvalid',
      'Use an effort level like high.'
    )
  }
]

const notSet = (): string =>
  translate('auto.components.settings.OrchestratorGameLeadSetting.notSet', 'Not set')

/** The project lead's overrides for this machine; launchPrompt, pushPrompt and rules stay in orca.yaml. */
export function ProjectOrchestratorGameLeadSetting({
  repoId,
  settings,
  projectLayer,
  updateSettings
}: {
  repoId: string
  settings: GameSettings
  projectLayer: OrchestratorGameLayer | undefined
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const local = settings.orchestratorGameProjects?.[repoId]
  const stored = local?.orchestrator
  const layers = { global: settings.orchestratorGame, project: projectLayer, local }
  // Why the host's snapshot: Orca's machine sets the cap no layer sets, as game.state does.
  const host = useGameHostProfile()
  const lead = resolveOrchestratorGameLead(layers, host)
  const below = { ...layers, local: undefined }
  const inherited = resolveOrchestratorGameLead(below, host)
  const set = <K extends keyof OrchestratorGameLead>(
    key: K,
    value: OrchestratorGameLead[K] | undefined
  ): void =>
    updateSettings({
      orchestratorGameProjects: withOrchestratorGameProjectLead(
        settings.orchestratorGameProjects,
        repoId,
        key,
        value
      )
    })
  const effective = (key: keyof OrchestratorGameLead, text: string): string =>
    `${text} · ${orchestratorGameSourceLabel(gameLeadSourceOf(layers, key))}`
  const onOff = orchestratorGameModeLabels()
  const switches: {
    key: 'autostart' | 'actions' | 'askBeforeResume' | 'memberGame' | 'recordAnswersOnTicket'
    label: string
    isOn: (one: OrchestratorGameLead) => boolean
  }[] = [
    {
      key: 'autostart',
      label: translate(
        'auto.components.settings.OrchestratorGameLeadSetting.autostart',
        'Start as lead'
      ),
      isOn: (one) => one.autostart === true
    },
    {
      key: 'actions',
      label: translate(
        'auto.components.settings.OrchestratorGameLeadSetting.actions',
        'Lead buttons'
      ),
      // Why: unset means on; Orca's buttons show unless a layer turns them off.
      isOn: (one) => one.actions !== false
    },
    {
      key: 'askBeforeResume',
      label: translate(
        'auto.components.settings.OrchestratorGameLeadSetting.askBeforeResume',
        'Ask before resuming'
      ),
      isOn: (one) => one.askBeforeResume === true
    },
    {
      key: 'memberGame',
      label: translate(
        'auto.components.settings.OrchestratorGameLeadSetting.memberGame',
        'Game in member panes'
      ),
      // Why: unset means on; a launched member loads the game unless a layer turns it off.
      isOn: (one) => one.memberGame !== false
    },
    {
      key: 'recordAnswersOnTicket',
      label: translate(
        'auto.components.settings.OrchestratorGameLeadSetting.recordAnswersOnTicket',
        'Record answers on the ticket'
      ),
      // Why: unset means on, so a project's lead keeps commenting answers until a layer turns it off.
      isOn: (one) => one.recordAnswersOnTicket !== false
    }
  ]
  const accountsText = {
    label: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.accounts',
      'Member accounts'
    ),
    default: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.accountsDefault',
      "Orca's account"
    ),
    auto: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.accountsAuto',
      'Most free quota'
    ),
    defaultOption: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.accountsDefaultOption',
      "Orca's"
    ),
    autoOption: translate(
      'auto.components.settings.OrchestratorGameLeadSetting.accountsAutoOption',
      'Most free'
    )
  }
  // Why own values for a list and unset: neither is 'auto', so Most free stays a distinct pick.
  const accountsChoiceOf = (one: OrchestratorGameLead): string =>
    Array.isArray(one.accounts) ? 'list' : (one.accounts ?? 'unset')
  const accountsTextOf = (one: OrchestratorGameLead): string =>
    Array.isArray(one.accounts)
      ? one.accounts.join(', ')
      : one.accounts === 'default'
        ? accountsText.default
        : accountsText.auto
  const textOf = (key: LeadTextKey): string => {
    const value = lead[key]
    if (value !== undefined) {
      return String(value)
    }
    return key === 'effort' && lead.model === undefined
      ? translate(
          'auto.components.settings.OrchestratorGameLeadSetting.effortNeedsModel',
          'Used only with a model'
        )
      : notSet()
  }

  return (
    <div data-slot="game-lead-settings" className="space-y-1 pt-3">
      <SettingsSubsectionHeader
        title={translate('auto.components.settings.OrchestratorGameLeadSetting.title', 'Lead')}
        description={translate(
          'auto.components.settings.OrchestratorGameLeadSetting.description',
          'The session that talks to you and launches one member per ticket. orca.yaml sets the project default; these override it on this machine.'
        )}
      />
      {switches.map((row) => (
        <InheritableSegmentedRow
          key={row.key}
          label={row.label}
          options={[
            { value: 'true', label: onOff.on },
            { value: 'false', label: onOff.off }
          ]}
          applied={String(row.isOn(lead))}
          source={orchestratorGameSourceLabel(gameLeadSourceOf(layers, row.key))}
          inherited={{
            value: String(row.isOn(inherited)),
            label: row.isOn(inherited) ? onOff.on : onOff.off,
            source: orchestratorGameSourceLabel(gameLeadSourceOf(below, row.key))
          }}
          isOverridden={stored?.[row.key] !== undefined}
          onPick={(next) => set(row.key, next === undefined ? undefined : next === 'true')}
        />
      ))}
      <InheritableSegmentedRow
        label={accountsText.label}
        options={[
          { value: 'default', label: accountsText.defaultOption },
          { value: 'auto', label: accountsText.autoOption }
        ]}
        // Why: an allow-list comes from orca.yaml; Settings can only override it with default or auto.
        // Why auto when unset: Most free applies; 'unset' stays only for the inherited comparison.
        applied={lead.accounts === undefined ? 'auto' : accountsChoiceOf(lead)}
        source={orchestratorGameSourceLabel(gameLeadSourceOf(layers, 'accounts'))}
        appliedLabel={accountsTextOf(lead)}
        inherited={{
          value: accountsChoiceOf(inherited),
          label: accountsTextOf(inherited),
          source: orchestratorGameSourceLabel(gameLeadSourceOf(below, 'accounts'))
        }}
        isOverridden={stored?.accounts !== undefined}
        onPick={(next) => set('accounts', next === 'default' || next === 'auto' ? next : undefined)}
      />
      {fields().map((field) => {
        const value = stored?.[field.key]
        const text = value === undefined ? '' : String(value)
        return (
          <LeadTextRow
            key={`${field.key}:${text}`}
            field={field}
            stored={text}
            description={effective(field.key, textOf(field.key))}
            placeholder={String(inherited[field.key] ?? notSet())}
            onCommit={(next) => set(field.key, next)}
          />
        )
      })}
      <LeadCompactionLimitRows
        layers={layers}
        below={below}
        lead={lead}
        inherited={inherited}
        stored={stored}
        set={set}
      />
      <p className="text-xs text-muted-foreground">
        {translate(
          'auto.components.settings.OrchestratorGameLeadSetting.yamlOnly',
          "The launch prompt and the project's rules live in orca.yaml under orchestratorGame.orchestrator."
        )}
      </p>
    </div>
  )
}
