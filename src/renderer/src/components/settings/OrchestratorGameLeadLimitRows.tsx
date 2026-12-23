import type {
  OrchestratorGameLayer,
  OrchestratorGameSource
} from '../../../../shared/orchestrator-game-config'
import { gameLeadSourceOf } from '../../../../shared/orchestrator-game-lead-source'
import {
  DEFAULT_GAME_COMPACTION_LIMIT,
  GAME_COMPACTION_LIMIT_MAX,
  type GameFreshLeadAtLimit,
  type OrchestratorGameLead
} from '../../../../shared/orchestrator-game-lead'
import { orchestratorGameSourceLabel } from './orchestrator-game-setting-labels'
import { InheritableSegmentedRow } from './InheritableSettingRow'
import { LeadTextRow } from './OrchestratorGameLeadTextRow'
import { translate } from '@/i18n/i18n'

type Layers = Partial<Record<Exclude<OrchestratorGameSource, 'default'>, OrchestratorGameLayer>>

/** The lead's compaction limit and what happens at it (ORCA-1338, ORCA-1809). */
export function LeadCompactionLimitRows({
  layers,
  below,
  lead,
  inherited,
  stored,
  set
}: {
  layers: Layers
  /** The layers without this machine's, which Reset goes back to. */
  below: Layers
  lead: OrchestratorGameLead
  inherited: OrchestratorGameLead
  stored: Partial<OrchestratorGameLead> | undefined
  set: <K extends keyof OrchestratorGameLead>(
    key: K,
    value: OrchestratorGameLead[K] | undefined
  ) => void
}): React.JSX.Element {
  const source = (from: Layers, key: keyof OrchestratorGameLead): string =>
    orchestratorGameSourceLabel(gameLeadSourceOf(from, key))
  const limitOf = (one: OrchestratorGameLead): number =>
    one.compactionLimit ?? DEFAULT_GAME_COMPACTION_LIMIT
  const storedLimit = stored?.compactionLimit === undefined ? '' : String(stored.compactionLimit)
  const choices: { value: GameFreshLeadAtLimit; label: string }[] = [
    {
      value: 'auto',
      label: translate(
        'auto.components.settings.OrchestratorGameLeadSetting.freshLeadAuto',
        'Automatic'
      )
    },
    {
      value: 'offer',
      label: translate(
        'auto.components.settings.OrchestratorGameLeadSetting.freshLeadOffer',
        'Ask me'
      )
    }
  ]
  // Why offer when unset: Orca asks first unless a layer chose auto.
  const choiceOf = (one: OrchestratorGameLead): GameFreshLeadAtLimit =>
    one.freshLeadAtLimit ?? 'offer'
  const labelOf = (value: GameFreshLeadAtLimit): string =>
    choices.find((one) => one.value === value)?.label ?? value

  return (
    <>
      <LeadTextRow
        key={`compactionLimit:${storedLimit}`}
        field={{
          key: 'compactionLimit',
          label: translate(
            'auto.components.settings.OrchestratorGameLeadSetting.compactionLimit',
            'Compaction limit'
          ),
          invalid: translate(
            'auto.components.settings.OrchestratorGameLeadSetting.compactionLimitInvalid',
            'Enter a whole number from 1 to {{value0}}.',
            { value0: GAME_COMPACTION_LIMIT_MAX }
          )
        }}
        stored={storedLimit}
        description={`${limitOf(lead)} · ${source(layers, 'compactionLimit')}`}
        placeholder={String(limitOf(inherited))}
        onCommit={(next) => set('compactionLimit', next as number | undefined)}
      />
      <InheritableSegmentedRow
        label={translate(
          'auto.components.settings.OrchestratorGameLeadSetting.freshLeadAtLimit',
          'At the compaction limit'
        )}
        text={translate(
          'auto.components.settings.OrchestratorGameLeadSetting.freshLeadAtLimitText',
          "When the lead's conversation reaches the limit, Automatic starts a fresh lead from its handoff by itself; Ask me asks you first."
        )}
        options={choices}
        applied={choiceOf(lead)}
        source={source(layers, 'freshLeadAtLimit')}
        inherited={{
          value: choiceOf(inherited),
          label: labelOf(choiceOf(inherited)),
          source: source(below, 'freshLeadAtLimit')
        }}
        isOverridden={stored?.freshLeadAtLimit !== undefined}
        onPick={(next) =>
          set('freshLeadAtLimit', next === 'auto' || next === 'offer' ? next : undefined)
        }
      />
    </>
  )
}
