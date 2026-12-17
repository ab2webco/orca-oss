import React from 'react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useAppStore } from '@/store'
import { OnboardingCheckRow } from './OnboardingCheckRow'
import type { OnboardingCheck } from './onboarding-checks'
import {
  useGuidedAccount,
  useGuidedLead,
  useGuidedProject,
  useGuidedTracker
} from './onboarding-guided-sources'
import {
  onboardingStepCanAdvance,
  onboardingStepsOf,
  type OnboardingStepId,
  type OnboardingWorkMode
} from './onboarding-steps'
import { onboardingStepCopy } from './onboarding-step-copy'
import { modeCheckOf, useOnboardingReadiness } from './onboarding-readiness'
import { OnboardingModeChoice, OnboardingReadinessPreview } from './OnboardingModeStep'
import { getAgentLabel } from '@/lib/agent-catalog'
import { launchAgentInNewTab } from '@/lib/launch-agent-in-new-tab'
import {
  useProjectTree,
  useSystemLoginQuota,
  useTrackerColumns
} from './onboarding-preview-sources'
import {
  AccountPreview,
  LeadPreview,
  ProjectPreview,
  TrackerPreview
} from './OnboardingStepPreviews'
import {
  AccountAnswer,
  AddAccount,
  AddAnotherProject,
  ConnectTracker
} from './OnboardingStepAnswers'

const PROVIDER_NAMES: Record<string, string> = {
  plane: 'Plane',
  linear: 'Linear',
  jira: 'Jira',
  github: 'GitHub',
  gitlab: 'GitLab'
}

/**
 * The first run, one question per screen: each step's answer is prefilled from what Orca detects,
 * checked live, and previewed on the right; a red required check keeps Next shut (ORCA-1652).
 */
export function OnboardingGuidedSetup({
  step: moved,
  onStepChange: setMoved,
  mode: picked,
  onModeChange,
  onCustomize,
  onDone,
  onLater
}: {
  /** The step the person moved to; null until they move. */
  step: number | null
  onStepChange: (step: number) => void
  /** One agent or a team, as the person picked; null until they pick. */
  mode: OnboardingWorkMode | null
  onModeChange: (mode: OnboardingWorkMode) => void
  onCustomize: () => void
  onDone: () => void
  onLater: () => void
}): React.JSX.Element {
  // Why background: keeps the team read going under the modal, so the lead step sees its start.
  useTeamPanelModel({ background: true })
  const now = useNow(1_000)
  const project = useGuidedProject()
  const lead = useGuidedLead(now)
  const account = useGuidedAccount(lead.check.kind === 'ok')
  const tracker = useGuidedTracker()
  const tree = useProjectTree()
  const systemQuota = useSystemLoginQuota()
  const columns = useTrackerColumns(tracker.provider, tracker.project)
  const settingsReady = useAppStore((s) => s.settings !== null)
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const readiness = useOnboardingReadiness()
  // Why a running lead picks team: a reopened run with its team at work has already chosen.
  const mode = picked ?? (lead.check.kind === 'ok' ? 'team' : null)
  const steps = onboardingStepsOf(mode)
  const DONE = steps.length
  const agentName = readiness.agent ? getAgentLabel(readiness.agent) : null
  const checks: Record<OnboardingStepId, OnboardingCheck> = {
    mode: modeCheckOf(mode, readiness),
    project: project.check,
    account: account.check,
    tracker: tracker.check,
    lead: lead.check
  }
  const allPass = steps.every((step) => onboardingStepCanAdvance(step, checks[step]))
  // Why null until moved: a reopened run whose steps all pass lands on All set, not step 1.
  const index = moved ?? (allPass && settingsReady ? DONE : 0)
  const providerName = tracker.provider
    ? (PROVIDER_NAMES[tracker.provider] ?? tracker.provider)
    : null
  const accountName = account.local
    ? account.labelOf(account.selectedId)
    : translate('onboarding.account.remoteName', 'This project’s machine')
  const selectedRow = account.rows.find((row) => row.id === account.selectedId) ?? null
  const accountQuota = selectedRow
    ? { session: selectedRow.sessionPercent, weekly: selectedRow.weeklyPercent }
    : systemQuota

  const rowOf = (step: OnboardingStepId, trailing: React.ReactNode = null): React.JSX.Element => {
    switch (step) {
      case 'mode':
        return (
          <OnboardingCheckRow
            id="mode"
            label={translate('onboarding.mode.label', 'How you work')}
            check={checks.mode}
            okText={
              mode === 'agent'
                ? translate('onboarding.mode.agent.title', 'One agent')
                : translate('onboarding.mode.team.title', 'A team')
            }
          />
        )
      case 'project':
        return (
          <OnboardingCheckRow
            id="project"
            label={translate('onboarding.project.label', 'Project')}
            check={project.check}
            okText={tree.name ?? translate('onboarding.project.ok', 'Workspace open')}
            fixLabel={
              project.check.kind === 'fail' && project.check.reason === 'no-workspace'
                ? translate('onboarding.project.open', 'Open a workspace')
                : translate('onboarding.project.add', 'Add a project')
            }
            onFix={project.fix}
            trailing={trailing}
          />
        )
      case 'account':
        return (
          <OnboardingCheckRow
            id="account"
            label={translate('onboarding.account.label', 'Agent account')}
            check={account.check}
            okText={accountName}
            fixLabel={translate('onboarding.account.fix', 'Open accounts')}
            onFix={account.fix}
            trailing={trailing}
          />
        )
      case 'tracker':
        return (
          <OnboardingCheckRow
            id="tracker"
            label={translate('onboarding.tracker.label', 'Tracker')}
            check={tracker.check}
            okText={
              providerName
                ? translate('onboarding.tracker.connected', '{{name}} connected', {
                    name: providerName
                  })
                : translate(
                    'onboarding.tracker.none',
                    'None set; the lead works from what you ask it'
                  )
            }
            fixLabel={translate('onboarding.tracker.fix', 'Connect')}
            onFix={tracker.fix}
            onRetry={tracker.retry}
            trailing={trailing}
          />
        )
      case 'lead':
        return (
          <OnboardingCheckRow
            id="lead"
            label={translate('onboarding.lead.label', 'Lead')}
            check={lead.check}
            okText={
              lead.check.kind === 'ok' && lead.check.detail
                ? translate('onboarding.lead.okOn', 'Running on {{host}}', {
                    host: lead.check.detail
                  })
                : translate('onboarding.lead.ok', 'Running')
            }
            todoText={
              lead.unreadHosts.length > 0
                ? translate(
                    'teamSidebar.projectLead.startedUnread',
                    '{{hosts}} did not answer, so a lead there would not show',
                    { hosts: lead.unreadHosts.join(', ') }
                  )
                : account.local
                  ? translate('onboarding.lead.on', 'On {{account}}', { account: accountName })
                  : undefined
            }
            action={
              lead.start ? (
                <Button
                  data-onboarding-start-lead=""
                  size="sm"
                  onClick={() => lead.start?.(account.local ? account.selectedId : null)}
                >
                  {translate('onboarding.lead.start', 'Start lead')}
                </Button>
              ) : null
            }
            onRetry={lead.retry}
          />
        )
    }
  }

  // Why one card per step: the answer carries its own check, so nothing is said twice.
  const stepBodyOf = (step: OnboardingStepId): React.JSX.Element => {
    switch (step) {
      case 'mode':
        return (
          <OnboardingModeChoice
            mode={mode}
            onPick={(next) => {
              // Why pin the step: with every check green, an unmoved run lands on All set.
              if (moved === null) {
                setMoved(index)
              }
              onModeChange(next)
            }}
          />
        )
      case 'project':
        return rowOf('project', project.check.kind === 'ok' ? <AddAnotherProject /> : null)
      case 'account':
        return account.local && account.rows.length > 0 ? (
          <>
            <AccountAnswer account={account} />
            {account.check.kind === 'ok' ? null : rowOf('account')}
          </>
        ) : (
          rowOf('account', account.local ? <AddAccount onAdd={account.fix} /> : null)
        )
      case 'tracker':
        return rowOf(
          'tracker',
          providerName === null ? <ConnectTracker onConnect={tracker.fix} /> : null
        )
      case 'lead':
        return rowOf('lead')
    }
  }

  const previewOf = (step: OnboardingStepId): React.JSX.Element => {
    switch (step) {
      case 'mode':
        return <OnboardingReadinessPreview mode={mode} readiness={readiness} />
      case 'project':
        return <ProjectPreview tree={tree} />
      case 'account':
        return <AccountPreview name={accountName} quota={account.local ? accountQuota : null} />
      case 'tracker':
        return (
          <TrackerPreview providerName={providerName} project={tracker.project} columns={columns} />
        )
      case 'lead':
        return <LeadPreview check={lead.check} />
    }
  }

  const step = index < DONE ? steps[index] : null
  const canAdvance = step ? onboardingStepCanAdvance(step, checks[step]) : allPass
  const counter = translate('onboarding.guided.counter', '{{current}} of {{total}}', {
    current: Math.min(index + 1, DONE),
    total: DONE
  })
  const copy = step ? onboardingStepCopy(step, mode) : null

  return (
    <div
      data-onboarding-guided=""
      data-onboarding-step={step ?? 'done'}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-xs font-medium text-muted-foreground">
          {translate('onboarding.guided.eyebrow', 'Welcome to Orca Lab')}
        </span>
        <span className="flex-1" />
        <span data-onboarding-counter="" className="text-xs tabular-nums text-muted-foreground">
          {step ? counter : translate('onboarding.guided.counterDone', 'Done')}
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={DONE}
        aria-valuenow={index}
        className="mt-3 h-1 w-full shrink-0 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${(Math.min(index + (step ? 1 : 0), DONE) / DONE) * 100}%` }}
        />
      </div>

      {step && copy ? (
        <div className="mt-8 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-10">
          <div
            data-onboarding-question=""
            className="scrollbar-sleek flex min-h-0 flex-col gap-5 overflow-y-auto pr-1"
          >
            <div>
              <h1 className="text-[30px] font-semibold leading-[1.15] tracking-tight text-foreground">
                {copy.title}
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{copy.text}</p>
            </div>
            {stepBodyOf(step)}
          </div>
          <div className="flex min-h-0 flex-col">{previewOf(step)}</div>
        </div>
      ) : (
        <div
          data-onboarding-summary=""
          className="scrollbar-sleek mt-8 min-h-0 flex-1 overflow-y-auto pr-1"
        >
          <h1 className="text-[30px] font-semibold leading-[1.15] tracking-tight text-foreground">
            {translate('onboarding.guided.readyTitle', 'All set')}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            {mode === 'agent'
              ? translate(
                  'onboarding.guided.readySubtitleAgent',
                  'Every step checked. {{agent}} opens in this project.',
                  { agent: agentName ?? '' }
                )
              : translate(
                  'onboarding.guided.readySubtitle',
                  'Every step checked. Your lead is running and ready for work.'
                )}
          </p>
          <div className="mt-6 flex max-w-2xl flex-col gap-2">
            {steps.map((one) => (
              <React.Fragment key={one}>{rowOf(one)}</React.Fragment>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 flex shrink-0 items-center gap-2">
        <Button data-onboarding-customize="" variant="ghost" onClick={onCustomize}>
          {translate('onboarding.guided.customize', 'Customize')}
        </Button>
        <span className="flex-1" />
        {step ? (
          <Button data-onboarding-later="" variant="ghost" onClick={onLater}>
            {translate('onboarding.guided.later', 'Finish later')}
          </Button>
        ) : null}
        {index > 0 ? (
          <Button
            data-onboarding-back=""
            variant="outline"
            onClick={() => setMoved(Math.max(0, index - 1))}
          >
            {translate('onboarding.guided.back', 'Back')}
          </Button>
        ) : null}
        {step ? (
          <Button
            data-onboarding-next=""
            disabled={!canAdvance}
            onClick={() => setMoved(index + 1)}
          >
            {translate('onboarding.guided.next', 'Next')}
          </Button>
        ) : (
          <Button
            data-onboarding-done={mode ?? ''}
            disabled={!allPass}
            onClick={() => {
              // Why here: One agent's run ends by opening that agent where the person works.
              if (mode === 'agent' && readiness.agent && worktreeId) {
                launchAgentInNewTab({ agent: readiness.agent, worktreeId })
              }
              onDone()
            }}
          >
            {mode === 'agent' && agentName
              ? translate('onboarding.guided.doneAgent', 'Open {{agent}}', { agent: agentName })
              : translate('onboarding.guided.done', 'Start working')}
          </Button>
        )}
      </div>
    </div>
  )
}
