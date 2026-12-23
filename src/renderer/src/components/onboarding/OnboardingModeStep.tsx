import React from 'react'
import { Check, Network, SquareTerminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { OnboardingCheckRow } from './OnboardingCheckRow'
import type { OnboardingReadiness } from './onboarding-readiness'
import type { OnboardingWorkMode } from './onboarding-steps'

function ModeCard({
  mode,
  checked,
  icon,
  title,
  text,
  onPick
}: {
  mode: OnboardingWorkMode
  checked: boolean
  icon: React.ReactNode
  title: string
  text: string
  onPick: (mode: OnboardingWorkMode) => void
}): React.JSX.Element {
  return (
    <label
      data-onboarding-mode={mode}
      data-checked={checked ? 'true' : undefined}
      className={cn(
        'flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[3px] has-[:focus-visible]:outline-ring',
        checked
          ? 'border-foreground bg-card shadow-[0_0_0_1px_var(--foreground),0_4px_14px_rgb(0_0_0/0.08)]'
          : 'group border-foreground/15 bg-card/60 hover:border-foreground/40 hover:bg-card'
      )}
    >
      <input
        type="radio"
        name="onboarding-mode"
        checked={checked}
        onChange={() => onPick(mode)}
        className="sr-only"
      />
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-semibold text-foreground">{title}</span>
        <span className="text-[12.5px] leading-[18px] text-muted-foreground">{text}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          'mt-1 flex size-[18px] shrink-0 items-center justify-center rounded-full border',
          checked
            ? 'border-foreground bg-foreground text-background'
            : 'border-foreground/30 group-hover:border-foreground'
        )}
      >
        {checked ? <Check className="size-3" strokeWidth={3} /> : null}
      </span>
    </label>
  )
}

/** The first question: one agent in this project, or a team run by a lead (ORCA-1783). */
export function OnboardingModeChoice({
  mode,
  onPick
}: {
  mode: OnboardingWorkMode | null
  onPick: (mode: OnboardingWorkMode) => void
}): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={translate('onboarding.mode.label', 'How you work')}
      className="flex flex-col gap-2.5"
    >
      <ModeCard
        mode="agent"
        checked={mode === 'agent'}
        icon={<SquareTerminal className="size-4" aria-hidden="true" />}
        title={translate('onboarding.mode.agent.title', 'One agent')}
        text={translate(
          'onboarding.mode.agent.text',
          'An agent works in this project with you, one task at a time.'
        )}
        onPick={onPick}
      />
      <ModeCard
        mode="team"
        checked={mode === 'team'}
        icon={<Network className="size-4" aria-hidden="true" />}
        title={translate('onboarding.mode.team.title', 'A team')}
        text={translate(
          'onboarding.mode.team.text',
          'A lead takes your requests and hands each task to a member in its own workspace, on any host.'
        )}
        onPick={onPick}
      />
    </div>
  )
}

/** What this machine has, read live, beside the choice: each row says what the choice needs. */
export function OnboardingReadinessPreview({
  mode,
  readiness
}: {
  mode: OnboardingWorkMode | null
  readiness: OnboardingReadiness
}): React.JSX.Element {
  const openAgentSettings = (): void => {
    const state = useAppStore.getState()
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  }
  const fix = translate('onboarding.readiness.agentsFix', 'Agent settings')
  return (
    <section
      data-onboarding-preview="readiness"
      aria-label={translate('onboarding.readiness.title', 'Ready to start')}
      className="flex flex-col gap-2 rounded-xl border border-border bg-card/60 p-3"
    >
      <h2 className="px-1 text-xs font-medium text-muted-foreground">
        {translate('onboarding.readiness.title', 'Ready to start')}
      </h2>
      <OnboardingCheckRow
        id="git"
        label={translate('onboarding.readiness.git', 'Git')}
        check={readiness.git}
        okText={translate('onboarding.readiness.gitOk', 'Installed')}
        onRetry={readiness.retry}
      />
      <OnboardingCheckRow
        id="agents"
        label={translate('onboarding.readiness.agents', 'Agent CLI')}
        check={readiness.agents}
        okText={
          readiness.agents.kind === 'ok' && readiness.agents.detail
            ? readiness.agents.detail
            : translate('onboarding.readiness.gitOk', 'Installed')
        }
        fixLabel={fix}
        onFix={openAgentSettings}
        onRetry={readiness.retry}
      />
      {mode === 'team' ? (
        <OnboardingCheckRow
          id="claude"
          label={translate('onboarding.readiness.claude', 'Claude Code for the lead')}
          check={readiness.claude}
          okText={translate('onboarding.readiness.gitOk', 'Installed')}
          fixLabel={fix}
          onFix={openAgentSettings}
          onRetry={readiness.retry}
        />
      ) : null}
    </section>
  )
}
