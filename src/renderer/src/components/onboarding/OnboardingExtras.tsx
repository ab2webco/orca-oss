import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { GamePanelSetting } from '@/components/settings/OrchestratorGamePanelSetting'
import { NativeChatExperimentalSetting } from '@/components/settings/NativeChatExperimentalSetting'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import { OnboardingLeadModel } from './OnboardingLeadModel'

function Section({
  id,
  title,
  children
}: {
  id: string
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section data-onboarding-extra={id} className="flex flex-col gap-2">
      <h2 className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  )
}

/**
 * Customize: optional extras after the guided run, each the same editor Settings shows, so both
 * write the same settings (owner, ORCA-1652).
 */
export function OnboardingExtras({
  settings,
  updateSettings,
  onBack,
  onMoreSteps
}: {
  settings: GlobalSettings | null
  updateSettings: (updates: Partial<GlobalSettings>) => unknown
  onBack: () => void
  onMoreSteps: () => void
}): React.JSX.Element {
  const update = (updates: Partial<GlobalSettings>): void => void updateSettings(updates)
  const repoId = useAppStore((s) =>
    s.activeWorktreeId ? (s.getKnownWorktreeById(s.activeWorktreeId)?.repoId ?? null) : null
  )
  return (
    <div data-onboarding-extras="" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0">
        <h1 className="text-[34px] font-semibold leading-[1.15] tracking-tight text-foreground">
          {translate('onboarding.extras.title', 'Customize')}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
          {translate(
            'onboarding.extras.subtitle',
            'All optional. Settings holds the same choices whenever you want to change them.'
          )}
        </p>
      </div>

      <div className="scrollbar-sleek mt-8 flex min-h-0 max-w-3xl flex-1 flex-col gap-8 overflow-y-auto pr-1">
        {/* Why only with settings: the editors read them, and they load once the app hydrates. */}
        {settings ? (
          <>
            <Section id="scene" title={translate('onboarding.extras.scene', 'Team scene')}>
              <GamePanelSetting settings={settings} updateSettings={update} />
            </Section>
            <Section id="view" title={translate('onboarding.extras.view', 'Agent view')}>
              <NativeChatExperimentalSetting settings={settings} updateSettings={update} />
            </Section>
            {repoId ? (
              <Section id="model" title={translate('onboarding.extras.model', 'Lead model')}>
                <OnboardingLeadModel repoId={repoId} settings={settings} updateSettings={update} />
              </Section>
            ) : null}
          </>
        ) : null}
        <Section id="machines" title={translate('onboarding.extras.machines', 'Machines')}>
          <p className="text-sm text-muted-foreground">
            {translate(
              'onboarding.extras.machinesText',
              'Pair another computer to run members there too.'
            )}
          </p>
          <div>
            <Button
              data-onboarding-extra-pair=""
              variant="outline"
              size="sm"
              onClick={() => {
                const state = useAppStore.getState()
                state.openSettingsTarget({ pane: 'servers', repoId: null })
                state.openSettingsPage()
              }}
            >
              {translate('onboarding.extras.pair', 'Pair a machine')}
            </Button>
          </div>
        </Section>
        <Section id="more" title={translate('onboarding.extras.more', 'More')}>
          <button
            type="button"
            data-onboarding-extra-steps=""
            onClick={onMoreSteps}
            className="flex w-full max-w-xl items-center justify-between rounded-md border border-border px-3 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {translate(
              'onboarding.extras.steps',
              'Default agent, theme, task sources and notifications'
            )}
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </button>
        </Section>
      </div>

      <div className="mt-6 flex shrink-0 items-center">
        <Button data-onboarding-extras-back="" variant="ghost" onClick={onBack}>
          <ChevronLeft aria-hidden />
          {translate('onboarding.extras.back', 'Back to setup')}
        </Button>
      </div>
    </div>
  )
}
