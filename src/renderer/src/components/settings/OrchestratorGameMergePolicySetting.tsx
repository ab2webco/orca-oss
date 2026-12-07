import { useState } from 'react'
import { toast } from 'sonner'
import { parseOrcaYaml } from '../../../../shared/orca-yaml'
import {
  withOrcaYamlGameMergePolicy,
  withOrcaYamlGameSecondReview
} from '../../../../shared/orca-yaml-game-merge-policy-edit'
import { resolveOrchestratorGameLead } from '../../../../shared/orchestrator-game-config'
import { gameLeadSourceOf } from '../../../../shared/orchestrator-game-lead-source'
import {
  GAME_MERGE_POLICY_OVER_LINES_MAX,
  type GameMergeApprover,
  type GameMergePolicy,
  type GameOwnerWaits
} from '../../../../shared/orchestrator-game-merge-policy'
import { captureDirectSshMutationExpectation } from '@/lib/ssh-mutation-expectation'
import { useAppStore } from '../../store'
import { Input } from '../ui/input'
import {
  SettingsRow,
  SettingsSegmentedControl,
  SettingsSubsectionHeader,
  SettingsSwitchRow
} from './SettingsFormControls'
import { orchestratorGameSourceLabel } from './orchestrator-game-setting-labels'
import {
  orcaYamlWriteErrorText,
  readOrcaYamlText,
  useOrcaYamlFile,
  writeOrcaYamlEdit,
  type YamlFileArgs
} from './orca-yaml-settings-file'
import { translate } from '@/i18n/i18n'

type GameLayers = Parameters<typeof resolveOrchestratorGameLead>[0]
/** The file as shown, its policy, the warning that dropped a policy Orca could not read, and secondReview. */
type MergePolicyFile = {
  text: string
  policy?: GameMergePolicy
  warning?: string
  secondReview?: boolean
}
// Why 400: the size past which this repo's own PRs are split, a sane first line limit.
const FIRST_OVER_LINES = 400

async function readMergePolicyFile(args: YamlFileArgs): Promise<MergePolicyFile> {
  const text = await readOrcaYamlText(args)
  const parsed = parseOrcaYaml(text)
  return {
    text,
    policy: parsed?.orchestratorGame?.orchestrator?.mergePolicy,
    warning: parsed?.orchestratorGameWarnings?.find((one) => one.includes('.mergePolicy')),
    secondReview: parsed?.orchestratorGame?.secondReview === true
  }
}

function summaryOf(policy: GameMergePolicy | undefined): string {
  if (policy === undefined) {
    return translate('settings.mergePolicy.summaryUnset', 'No merge policy')
  }
  if (policy.approver === 'owner') {
    return translate('settings.mergePolicy.summaryOwner', 'You approve every PR')
  }
  if (policy.ownerWaits === 'user-visible') {
    return translate(
      'settings.mergePolicy.summaryUserVisible',
      'The lead approves; user-visible PRs wait for you'
    )
  }
  return policy.ownerWaits === 'over-lines'
    ? translate(
        'settings.mergePolicy.summaryOverLines',
        'The lead approves; PRs over {{count}} lines wait for you',
        { count: policy.overLines ?? FIRST_OVER_LINES }
      )
    : translate('settings.mergePolicy.summaryLead', 'The lead approves after the review')
}

function OverLinesRow(props: { stored: number; onCommit: (lines: number) => void }) {
  const { stored, onCommit } = props
  const [draft, setDraft] = useState(String(stored))
  const [isInvalid, setIsInvalid] = useState(false)
  const label = translate('settings.mergePolicy.overLines', 'Line limit')
  const commit = (): void => {
    const text = draft.trim()
    const lines = /^\d+$/.test(text) ? Number(text) : Number.NaN
    const valid = lines >= 1 && lines <= GAME_MERGE_POLICY_OVER_LINES_MAX
    setIsInvalid(!valid)
    if (valid && lines !== stored) {
      onCommit(lines)
    }
  }
  return (
    <SettingsRow
      label={label}
      description={
        <>
          {translate(
            'settings.mergePolicy.overLinesHelp',
            'Changed lines outside tests past which a PR waits for you.'
          )}
          {isInvalid ? (
            <span role="alert" className="block text-destructive">
              {translate(
                'settings.mergePolicy.overLinesInvalid',
                'Enter a whole number from 1 to {{max}}.',
                { max: GAME_MERGE_POLICY_OVER_LINES_MAX }
              )}
            </span>
          ) : null}
        </>
      }
      control={
        <Input
          aria-label={label}
          aria-invalid={isInvalid}
          value={draft}
          inputMode="numeric"
          className="h-8 w-24 text-xs md:text-xs"
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit()
            }
          }}
        />
      }
    />
  )
}

/** The project's merge policy, edited in orca.yaml itself so every machine and the phone read it (ORCA-1337). */
export function ProjectOrchestratorGameMergePolicySetting({
  layers: below,
  rootPath,
  connectionId,
  isReachable
}: {
  layers: GameLayers
  /** The worktree whose orca.yaml the running game reads, so a save here is what it uses. */
  rootPath: string
  connectionId: string | undefined
  isReachable: boolean
}): React.JSX.Element {
  const yaml = useOrcaYamlFile({ rootPath, connectionId, isReachable }, readMergePolicyFile)
  const [isSaving, setIsSaving] = useState(false)
  const policy = yaml.file?.policy
  // Why the file's policy: what was just saved shows its source before the game reloads orca.yaml.
  const orchestrator = { ...below.project?.orchestrator, mergePolicy: policy }
  const layers = { ...below, project: { ...below.project, orchestrator } }
  const applied = resolveOrchestratorGameLead(layers).mergePolicy
  const source = orchestratorGameSourceLabel(gameLeadSourceOf(layers, 'mergePolicy'))
  const disabled = yaml.file === null || isSaving

  const write = async (
    edit: (text: string) => ReturnType<typeof withOrcaYamlGameMergePolicy>,
    shownAfter: (text: string) => MergePolicyFile
  ): Promise<void> => {
    const shown = yaml.file
    if (!shown || isSaving) {
      return
    }
    setIsSaving(true)
    try {
      const text = await writeOrcaYamlEdit({
        fs: window.api.fs,
        rootPath,
        connectionId,
        expectation: connectionId
          ? captureDirectSshMutationExpectation(useAppStore.getState(), connectionId)
          : undefined,
        shown: shown.text,
        edit
      })
      yaml.setFile(shownAfter(text))
    } catch (error) {
      toast.error(orcaYamlWriteErrorText(error))
    } finally {
      setIsSaving(false)
    }
  }
  const save = (next: GameMergePolicy | null): Promise<void> =>
    write(
      (now) => withOrcaYamlGameMergePolicy(now, next),
      (text) => ({ text, ...(next && { policy: next }), secondReview: yaml.file?.secondReview })
    )
  const saveSecondReview = (on: boolean): Promise<void> =>
    write(
      (now) => withOrcaYamlGameSecondReview(now, on),
      (text) => ({ ...yaml.file, text, secondReview: on })
    )
  const options = <T extends string>(rows: [T, string][]) =>
    rows.map(([value, label]) => ({ value, label, disabled }))
  const approverLabel = translate('settings.mergePolicy.approver', 'Approves')
  const waitsLabel = translate('settings.mergePolicy.ownerWaits', 'Waits for you')

  return (
    <div data-slot="game-merge-policy-settings" className="space-y-1 pt-3">
      <SettingsSubsectionHeader
        title={translate('settings.mergePolicy.title', 'Merge policy')}
        description={translate(
          'settings.mergePolicy.description',
          "Who approves a member's PR once an independent review finds nothing open, and which PRs still wait for you. Saved in orca.yaml for the whole project."
        )}
      />
      <SettingsRow
        label={approverLabel}
        description={
          <span data-slot="game-row-source" className="block">
            {`${summaryOf(applied)} · ${source}`}
            {yaml.file?.warning ? (
              <span role="alert" className="block text-destructive">
                {yaml.file.warning}
              </span>
            ) : null}
          </span>
        }
        control={
          <SettingsSegmentedControl
            value={policy?.approver ?? 'unset'}
            ariaLabel={approverLabel}
            size="sm"
            options={options<GameMergeApprover | 'unset'>([
              ['unset', translate('settings.mergePolicy.unset', 'Not set')],
              ['lead', translate('settings.mergePolicy.lead', 'Lead')],
              ['owner', translate('settings.mergePolicy.owner', 'You')]
            ])}
            onChange={(approver) =>
              void save(
                approver === 'unset' ? null : { ...(policy ?? { ownerWaits: 'none' }), approver }
              )
            }
          />
        }
      />
      {policy?.approver === 'lead' ? (
        <SettingsRow
          label={waitsLabel}
          description={translate(
            'settings.mergePolicy.ownerWaitsHelp',
            'PRs you still approve. The lead judges which ones users notice.'
          )}
          control={
            <SettingsSegmentedControl
              value={policy.ownerWaits}
              ariaLabel={waitsLabel}
              size="sm"
              options={options<GameOwnerWaits>([
                ['none', translate('settings.mergePolicy.waitsNone', 'None')],
                [
                  'user-visible',
                  translate('settings.mergePolicy.waitsUserVisible', 'User-visible')
                ],
                ['over-lines', translate('settings.mergePolicy.waitsOverLines', 'Over a size')]
              ])}
              onChange={(ownerWaits) =>
                void save(
                  ownerWaits === 'over-lines'
                    ? { ...policy, ownerWaits, overLines: policy.overLines ?? FIRST_OVER_LINES }
                    : { ...policy, ownerWaits, overLines: undefined }
                )
              }
            />
          }
        />
      ) : null}
      {policy?.approver === 'lead' && policy.ownerWaits === 'over-lines' ? (
        <OverLinesRow
          key={policy.overLines}
          stored={policy.overLines ?? FIRST_OVER_LINES}
          onCommit={(overLines) => void save({ ...policy, overLines })}
        />
      ) : null}
      {policy ? (
        <SettingsSwitchRow
          label={translate('settings.mergePolicy.autoReview', 'Auto review')}
          description={translate(
            'settings.mergePolicy.autoReviewHelp',
            "Orca starts the reviewer itself once a member's PR is green with no review at its head."
          )}
          checked={policy.autoReview === true}
          disabled={disabled}
          onChange={() =>
            void save({ ...policy, autoReview: policy.autoReview ? undefined : true })
          }
        />
      ) : null}
      {policy ? (
        <SettingsSwitchRow
          label={translate('settings.mergePolicy.secondReview', 'Independent review of risky PRs')}
          description={translate(
            'settings.mergePolicy.secondReviewHelp',
            'With Auto review on, a green PR touching a risky area also gets a second reviewer: another provider when a paired host has one, or a blind same-model judge otherwise.'
          )}
          checked={yaml.file?.secondReview === true}
          disabled={disabled}
          onChange={() => void saveSecondReview(yaml.file?.secondReview !== true)}
        />
      ) : null}
    </div>
  )
}
