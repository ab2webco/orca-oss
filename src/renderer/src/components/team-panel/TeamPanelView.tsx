import { useEffect, useMemo, useState } from 'react'
import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import type {
  TeamPanelGameModel,
  TeamPanelModel,
  TeamStatus,
  TeamTabId
} from '../../../../shared/team-panel-model-types'
import { TeamActivityFilterContext, teamActivityRowsOf } from './team-activity-filter'
import {
  TeamReadError,
  TeamReadNotice,
  TeamReadStatusContext,
  teamReadStatusOf
} from './team-panel-read-error'
import { TeamSessionCount } from './team-panel-session-count'
import { TeamFirstRunHint } from './team-panel-first-run-hint'
import type { TeamPanelResolvedTab } from './team-panel-tab-definition'
import { pickTeamPanelTab, resolveTeamPanelTabs } from './team-panel-tab-registry'
import { TabStripEdgeCues, useTabStripCue } from './team-panel-tab-strip-cue'
import { useTeamPanelTabStore } from './team-panel-tab-store'
import {
  TeamPanelLoadingState,
  TeamPanelMessageState,
  TeamPanelUnavailableState
} from './team-panel-section-state'
import { TeamPanelLoadingShell } from './team-panel-loading-shell'
import { teamSectionErrorTitle, TeamRetryNowButton } from './team-panel-retry-now'
import type { TeamPanelModelSource } from './use-team-panel-model'
import type { TeamPanelLook } from './use-team-panel-look'
import { TeamXpRow } from './TeamXpRow'
import { TeamPanelScene } from '../team-scene/TeamPanelScene'
import { TeamDisplayCarousel } from './TeamDisplayCarousel'
import { useTeamSceneDiorama, useTeamSceneStyle } from '../team-scene/use-team-scene-style'

/** The team's project, else the active worktree's; null sends the gear to the global Panel settings. */
export function teamPanelSettingsRepoId(
  model: TeamPanelModel | null,
  activeRepoId: string | null,
  hasRepoSettings: (repoId: string) => boolean = () => true
): string | null {
  const repoId = model?.kind === 'team' ? model.repoId : activeRepoId
  // Why: a folder workspace's id (folder-workspace:<group>) or a removed repo has no settings pane.
  return repoId && hasRepoSettings(repoId) ? repoId : null
}

function TeamPanelHeader({
  model,
  activeRepoId,
  hasRepoSettings,
  onOpenSettings
}: {
  model: TeamPanelModel | null
  activeRepoId: string | null
  hasRepoSettings?: (repoId: string) => boolean
  onOpenSettings: (repoId: string | null) => void
}): React.JSX.Element {
  const settingsRepoId = teamPanelSettingsRepoId(model, activeRepoId, hasRepoSettings)
  const title =
    model?.kind === 'team'
      ? model.projectName
      : model?.kind === 'solo'
        ? translate('teamPanel.header.noTeamTitle', 'Your work')
        : translate('teamPanel.header.title', 'Team')
  const gearLabel = settingsRepoId
    ? translate('teamPanel.header.projectSettings', 'Project settings')
    : translate('teamPanel.header.panelSettings', 'Panel settings')
  return (
    <div className="flex h-11 min-h-11 items-center gap-2 pl-3 pr-1.5">
      <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{title}</h2>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={gearLabel}
            onClick={() => onOpenSettings(settingsRepoId)}
          >
            <Settings2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {gearLabel}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

function TeamPanelTabBody({
  tab,
  selectTab
}: {
  tab: TeamPanelResolvedTab
  selectTab: (tab: TeamTabId) => void
}): React.JSX.Element {
  const { view, copy } = tab
  switch (view.kind) {
    case 'loading':
      return <TeamPanelLoadingState rows={4} />
    case 'unavailable':
      return copy.unavailable ? (
        <TeamPanelMessageState title={copy.unavailable.title} text={copy.unavailable.text} />
      ) : (
        <TeamPanelUnavailableState title={copy.errorTitle} />
      )
    case 'error':
      return (
        <TeamPanelMessageState
          title={teamSectionErrorTitle(view, copy.errorTitle)}
          text={view.message}
          tone="error"
          footer={tab.retryNow ? <TeamRetryNowButton error={view} /> : null}
        />
      )
    case 'empty':
      return <TeamPanelMessageState title={copy.emptyTitle} text={copy.emptyText} />
    case 'ready':
      return <>{view.render(selectTab)}</>
  }
}

function TeamPanelTabs({ model }: { model: TeamPanelModel }): React.JSX.Element | null {
  const selected = useTeamPanelTabStore((s) => s.selected)
  const select = useTeamPanelTabStore((s) => s.select)
  const publishShown = useTeamPanelTabStore((s) => s.publishShown)
  const tabs = resolveTeamPanelTabs(model)
  const active = pickTeamPanelTab(tabs, selected)
  const shownId = active?.id ?? null
  useEffect(() => publishShown(shownId), [publishShown, shownId])
  const { activeTrigger, overflow, fit, stripProps } = useTabStripCue(
    active?.id,
    tabs.map((tab) => `${tab.id}:${tab.title}:${tab.count}`).join(),
    3
  )
  const tight = fit >= 2
  if (!active) {
    return null
  }
  return (
    <Tabs
      value={active.id}
      onValueChange={(value) => select(value as TeamTabId)}
      className="flex min-h-0 flex-1 flex-col gap-0"
    >
      {/* Why a container query: under 340 px, V28's narrow spacing and 12 px text fit five tabs at 280; narrower, the strip shortens its labels. */}
      <div className="@container relative shrink-0">
        <TabsList
          variant="line"
          aria-label={translate('teamPanel.tabs.label', 'Panel sections')}
          {...stripProps}
          className={`h-[35px] w-full shrink-0 justify-start overflow-x-auto border-b border-border [scrollbar-width:none] ${fit >= 3 ? 'gap-0.5 px-1' : tight ? 'gap-1 px-1' : 'gap-2.5 px-2 @[340px]:gap-4 @[340px]:px-3'}`}
        >
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.id}
              ref={tab.id === active.id ? activeTrigger : undefined}
              value={tab.id}
              aria-label={fit >= 1 && tab.shortTitle !== tab.title ? tab.title : undefined}
              className={`h-full flex-none gap-1 rounded-none px-0 transition-colors after:bottom-[-1px] ${tight ? 'text-[11px]' : 'text-[12px] @[340px]:gap-1.5 @[340px]:text-[13px]'}`}
            >
              {fit >= 1 ? tab.shortTitle : tab.title}
              {tab.count !== null ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive/15 px-1 text-[11px] font-semibold tabular-nums text-destructive">
                  {tab.count}
                </span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabStripEdgeCues overflow={overflow} />
      </div>
      {/* Why: the floating trigger covers this corner; the last row must scroll clear of it. The
          Inbox scrolls its own lists, so its Thread can pin the composer to the bottom (ORCA-1702). */}
      <TabsContent
        value={active.id}
        className={
          active.id === 'inbox'
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'min-h-0 flex-1 overflow-y-auto pb-24 scrollbar-sleek'
        }
      >
        {/* Why not Team: V28 draws it under the lead, and that tab places it there. */}
        {active.id === 'team' ? null : <TeamReadNotice />}
        <TeamPanelTabBody tab={active} selectTab={select} />
      </TabsContent>
    </Tabs>
  )
}

export function TeamPanelView({
  source,
  look,
  activeRepoId = null,
  hasRepoSettings,
  onOpenSettings,
  dock
}: {
  source: TeamPanelModelSource
  look: TeamPanelLook
  /** The active worktree's project, which the gear opens when there is no team. */
  activeRepoId?: string | null
  /** Whether a project has a settings pane; the gear falls back to the global one when not. */
  hasRepoSettings?: (repoId: string) => boolean
  onOpenSettings: (repoId: string | null) => void
  /** The action dock at the panel's foot; a slot so this view stays free of the store. */
  dock?: (model: TeamPanelGameModel) => React.ReactNode
}): React.JSX.Element {
  const { section, retry } = source
  const readStatus = useMemo(() => teamReadStatusOf(source), [source])
  const sceneStyle = useTeamSceneStyle()
  const diorama = useTeamSceneDiorama()
  const model = section.kind === 'ready' ? section.value : null
  // Why a scope, not an effect: the filter belongs to the list in view, so another tab visit or
  // a team view reads as unfiltered at once, with no frame of the stale filter.
  const tabVisit = useTeamPanelTabStore((s) => s.visit)
  const scope = `${tabVisit}:${model?.kind ?? ''}`
  const [picked, setPicked] = useState<{ status: TeamStatus; scope: string } | null>(null)
  const soloRows = model?.kind === 'solo' ? model.rows : null
  const candidate = picked?.scope === scope ? picked.status : null
  // Why: a live update can leave a filter with no session; the list then shows every one again.
  const activityFilter =
    candidate && soloRows && teamActivityRowsOf(soloRows, candidate).length > 0 ? candidate : null
  const filterState = useMemo(
    () => ({
      filter: activityFilter,
      setFilter: (status: TeamStatus | null) => setPicked(status ? { status, scope } : null)
    }),
    [activityFilter, scope]
  )
  const header = (
    <TeamPanelHeader
      model={model}
      activeRepoId={activeRepoId}
      hasRepoSettings={hasRepoSettings}
      onOpenSettings={onOpenSettings}
    />
  )
  const body = (
    <>
      {header}
      {model?.kind === 'team' && look === 'game' && model.xp ? <TeamXpRow xp={model.xp} /> : null}
      {model?.kind === 'solo' ? <TeamFirstRunHint /> : null}
      {model?.kind === 'solo' ? <TeamSessionCount rows={model.rows} /> : null}
      {section.kind === 'ready' ? (
        <TeamReadStatusContext.Provider value={readStatus}>
          <TeamPanelTabs model={section.value} />
        </TeamReadStatusContext.Provider>
      ) : section.kind === 'error' ? (
        <TeamReadError retry={retry} />
      ) : (
        <TeamPanelUnavailableState
          title={translate('teamPanel.state.modelUnavailableTitle', 'Team data is not available')}
        />
      )}
    </>
  )
  return (
    <TeamActivityFilterContext.Provider value={filterState}>
      <div
        className="flex min-h-0 flex-1 flex-col"
        data-testid="team-panel"
        data-team-panel-state={model?.kind ?? section.kind}
      >
        {section.kind === 'loading' ? (
          <TeamPanelLoadingShell look={look} team={section.team === true}>
            {header}
          </TeamPanelLoadingShell>
        ) : model?.kind === 'team' && look === 'game' ? (
          <TeamPanelScene
            model={model}
            style={sceneStyle}
            diorama={diorama}
            unconfirmed={source.updating === true}
          >
            {body}
          </TeamPanelScene>
        ) : (
          <>
            {model?.kind === 'team' && look === 'display' ? (
              <TeamDisplayCarousel model={model} />
            ) : null}
            {body}
          </>
        )}
        {model?.kind === 'team' && dock ? dock(model) : null}
      </div>
    </TeamActivityFilterContext.Provider>
  )
}
