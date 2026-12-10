import React from 'react'
import { Settings } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TeamCardFace } from '@/components/team-panel/TeamCardFace'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import { teamHostText } from '@/components/team-panel/team-card-text'
import { openGamePanelSettings } from '@/components/settings/game-panel-settings-link'
import { useLocalHostName } from '@/lib/use-local-host-name'
import type { TeamScenePortraitSubject } from '@/components/team-scene/team-scene-painter'
import type { TeamAgentFacts, TeamStatus } from '../../../../shared/team-panel-model-types'

/** The agent's header, as upstream's bot Home opens: face, name, what it is doing, then its actions and the gear. */
export function AgentHomeHeader({
  role,
  facts,
  tone,
  characterKey,
  title,
  line,
  lineAsks,
  repoId,
  actions
}: {
  role: TeamScenePortraitSubject['role']
  facts: TeamAgentFacts
  /** The mark's tone, from the same status reading as `line`. */
  tone: TeamStatus
  characterKey: string | null
  title: string
  line: string
  lineAsks: boolean
  repoId: string | null
  actions: React.ReactNode
}): React.JSX.Element {
  const localHostName = useLocalHostName()
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const settingsLabel = translate('teamSidebar.agent.settings', 'Team settings')
  return (
    <header data-agent-home-header="" className="flex items-start gap-2.5 px-3 pb-2 pt-3">
      <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-sm font-semibold text-muted-foreground">
        {/* Why an initial under the face: the classic look has no scene painter to draw one. */}
        <span aria-hidden="true">{facts.name.slice(0, 1).toUpperCase()}</span>
        <span className="absolute inset-0 grid place-items-center empty:hidden">
          <TeamCardFace
            who={{
              role,
              key: role === 'lead' ? 'lead' : facts.paneKey,
              characterKey,
              name: facts.name
            }}
          />
        </span>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-start gap-1.5">
          <span className="mt-[3px] shrink-0">
            <TeamStatusMark status={tone} />
          </span>
          <h2
            data-agent-home-title=""
            className="line-clamp-2 break-words text-[13px] font-semibold text-foreground"
          >
            {title}
          </h2>
        </div>
        <p
          data-agent-home-line=""
          className={cn(
            'line-clamp-2 break-words text-xs',
            lineAsks ? 'text-agent-question-text' : 'text-muted-foreground'
          )}
        >
          {line}
        </p>
        <p className="truncate text-[11px] text-muted-foreground">
          {teamHostText(facts.host, localHostName)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {actions}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-agent-home-settings=""
              aria-label={settingsLabel}
              className="text-muted-foreground hover:text-foreground"
              onClick={() =>
                openGamePanelSettings({ openSettingsTarget, openSettingsPage }, repoId)
              }
            >
              <Settings className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{settingsLabel}</TooltipContent>
        </Tooltip>
      </div>
    </header>
  )
}

/** One Home section: a quiet label and its body, as upstream's Items, Project and Automations read. */
export function AgentHomeSection({
  id,
  title,
  aside = null,
  children
}: {
  id: string
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section data-agent-home-section={id} className="flex flex-col gap-1 px-3 pt-3">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <span className="truncate">{title}</span>
        {aside}
      </h3>
      {children}
    </section>
  )
}

/** A plain line under a section for an empty list or a source this window cannot read. */
export function AgentHomeNote({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="break-words text-xs text-muted-foreground">{children}</p>
}
