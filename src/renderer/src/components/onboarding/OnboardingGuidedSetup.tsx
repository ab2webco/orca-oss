import React from 'react'
import { Check } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { TeamStartLeadButton } from '@/components/team-sidebar/team-start-lead'
import { useAppStore } from '@/store'
import { OnboardingCheckRow } from './OnboardingCheckRow'
import { onboardingReady } from './onboarding-checks'
import {
  useGuidedAccount,
  useGuidedLead,
  useGuidedProject,
  useGuidedTracker
} from './onboarding-guided-sources'

const PROVIDER_NAMES: Record<string, string> = {
  plane: 'Plane',
  linear: 'Linear',
  jira: 'Jira',
  github: 'GitHub',
  gitlab: 'GitLab'
}

function useProjectName(): string | null {
  return useAppStore((s) => {
    const repoId = s.activeWorktreeId
      ? (s.getKnownWorktreeById(s.activeWorktreeId)?.repoId ?? null)
      : null
    return s.repos.find((repo) => repo.id === repoId)?.displayName ?? null
  })
}

/**
 * The first run: only what a team needs to start, each requirement checked live, then a summary
 * and optional extras (owner, ORCA-1652).
 */
export function OnboardingGuidedSetup({
  onCustomize,
  onDone,
  onLater
}: {
  onCustomize: () => void
  onDone: () => void
  onLater: () => void
}): React.JSX.Element {
  // Why background: keeps the team read going under the modal, so the lead row sees its start.
  useTeamPanelModel({ background: true })
  const now = useNow(1_000)
  const projectName = useProjectName()
  const project = useGuidedProject()
  const lead = useGuidedLead(now)
  const account = useGuidedAccount(lead.check.kind === 'ok')
  const tracker = useGuidedTracker()
  const checks = [project.check, account.check, tracker.check, lead.check]
  const ready = onboardingReady(checks)
  const providerName = tracker.provider
    ? (PROVIDER_NAMES[tracker.provider] ?? tracker.provider)
    : null

  const projectFix =
    project.check.kind === 'fail' && project.check.reason === 'no-workspace'
      ? translate('onboarding.project.open', 'Open a workspace')
      : translate('onboarding.project.add', 'Add a project')
  const accountOk =
    account.label ??
    translate('onboarding.account.ok', 'Ready; pick the account when the lead starts')
  const trackerOk = providerName
    ? translate('onboarding.tracker.connected', '{{name}} connected', { name: providerName })
    : translate('onboarding.tracker.none', 'None set; the lead works from what you ask it')

  return (
    <div data-onboarding-guided="" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0">
        <div className="mb-2 text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
          {translate('onboarding.guided.eyebrow', 'Welcome to Orca Lab')}
        </div>
        <h1 className="text-[34px] font-semibold leading-[1.15] tracking-tight text-foreground">
          {ready
            ? translate('onboarding.guided.readyTitle', 'All set')
            : translate('onboarding.guided.title', 'Get your team running')}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
          {ready
            ? translate(
                'onboarding.guided.readySubtitle',
                'Every step checked. Your lead is running and ready for work.'
              )
            : translate(
                'onboarding.guided.subtitle',
                'Orca checks each step as you go. Fix what is red, then start the lead.'
              )}
        </p>
      </div>

      <div className="scrollbar-sleek mt-8 min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="flex max-w-2xl flex-col gap-2">
          <OnboardingCheckRow
            id="project"
            label={translate('onboarding.project.label', 'Project')}
            check={project.check}
            okText={projectName ?? translate('onboarding.project.ok', 'Workspace open')}
            fixLabel={projectFix}
            onFix={project.fix}
          />
          <OnboardingCheckRow
            id="account"
            label={translate('onboarding.account.label', 'Agent account')}
            check={account.check}
            okText={accountOk}
            fixLabel={translate('onboarding.account.fix', 'Open accounts')}
            onFix={account.fix}
          />
          <OnboardingCheckRow
            id="tracker"
            label={translate('onboarding.tracker.label', 'Tracker')}
            check={tracker.check}
            okText={trackerOk}
            fixLabel={translate('onboarding.tracker.fix', 'Connect')}
            onFix={tracker.fix}
            onRetry={tracker.retry}
          />
          <OnboardingCheckRow
            id="lead"
            label={translate('onboarding.lead.label', 'Lead')}
            check={lead.check}
            okText={translate('onboarding.lead.ok', 'Running')}
            action={
              lead.check.kind === 'todo' ? (
                <TeamStartLeadButton onStart={lead.start} menuClassName="z-[110]" />
              ) : null
            }
            onRetry={lead.retry}
          />
        </div>

        {ready ? (
          <div
            data-onboarding-summary=""
            className="mt-6 flex max-w-2xl flex-col gap-1.5 rounded-md border border-border bg-muted/30 px-4 py-3 text-sm"
          >
            {[
              projectName,
              account.label,
              providerName ?? translate('onboarding.summary.noTracker', 'No tracker'),
              translate('onboarding.summary.lead', 'Lead running')
            ]
              .filter((line): line is string => Boolean(line))
              .map((line) => (
                <span key={line} className="flex items-center gap-2">
                  <Check className="size-3.5 shrink-0 text-status-success" aria-hidden />
                  <span className="truncate">{line}</span>
                </span>
              ))}
          </div>
        ) : null}
      </div>

      <div className="mt-6 flex shrink-0 items-center gap-2">
        <Button data-onboarding-customize="" variant="ghost" onClick={onCustomize}>
          {translate('onboarding.guided.customize', 'Customize')}
        </Button>
        <span className="flex-1" />
        {ready ? null : (
          <Button data-onboarding-later="" variant="ghost" onClick={onLater}>
            {translate('onboarding.guided.later', 'Finish later')}
          </Button>
        )}
        <Button data-onboarding-done="" disabled={!ready} onClick={onDone}>
          {translate('onboarding.guided.done', 'Start working')}
        </Button>
      </div>
    </div>
  )
}
