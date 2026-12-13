import React from 'react'
import { Settings2 } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentAvatar } from './AgentAvatar'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import { teamHostText } from '@/components/team-panel/team-card-text'
import { openGamePanelSettings } from '@/components/settings/game-panel-settings-link'
import { useLocalHostName } from '@/lib/use-local-host-name'
import type { TeamScenePortraitSubject } from '@/components/team-scene/team-scene-painter'
import type { TeamAgentFacts, TeamStatus } from '../../../../shared/team-panel-model-types'

const NO_META: (string | null)[] = []

/** The agent's header, as upstream's bot Home opens: face, name, what it is doing, then its actions and the gear. */
export function AgentHomeHeader({
  role,
  facts,
  tone,
  characterKey,
  title,
  ticket = null,
  line,
  lineAsks,
  repoId,
  actions,
  model = null,
  steward = null,
  project = null,
  meta = NO_META,
  onOpen
}: {
  role: TeamScenePortraitSubject['role']
  facts: TeamAgentFacts
  /** The mark's tone, from the same status reading as `line`. */
  tone: TeamStatus
  characterKey: string | null
  title: string
  /** The member's ticket, after its name, muted and in mono as on its row (ORCA-1652). */
  ticket?: string | null
  line: string
  lineAsks: boolean
  repoId: string | null
  actions: React.ReactNode
  /** The model, after the host on the muted facts line, in the UI font (ORCA-1652). */
  model?: string | null
  /** The steward's last move while recent, as `↑ Steward`, after the model (ORCA-1692). */
  steward?: string | null
  /** The project, first on the facts line: the lead Home reads `project · host · model` (ORCA-1652). */
  project?: string | null
  /** More facts after the model: branch, phase, age. */
  meta?: (string | null)[]
  /** Opens the agent's own page from its face or name, as a member's row opens its Home. */
  onOpen?: () => void
}): React.JSX.Element {
  const localHostName = useLocalHostName()
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const settingsLabel = translate('teamSidebar.agent.settings', 'Team settings')
  // Why: the header is this agent's row on its Home; pointing at it rings its figure, and back.
  const { lit, rowProps } = useTeamSceneHoverRow(role === 'lead' ? 'lead' : facts.paneKey)
  const avatar = (
    <AgentAvatar
      who={{
        role,
        key: role === 'lead' ? 'lead' : facts.paneKey,
        characterKey,
        name: facts.name
      }}
      status={tone}
      size={40}
    />
  )
  return (
    // Why the actions on the name's row: the facts line keeps the full width at the panel's narrowest.
    <header
      data-agent-home-header=""
      {...rowProps}
      className={cn('flex items-start gap-2.5 px-3 pb-2 pt-3', lit && TEAM_ROW_LIT_CLASS)}
    >
      {onOpen ? (
        <button
          type="button"
          data-agent-home-open="avatar"
          aria-label={translate('teamSidebar.agent.openPage', 'Open {{name}}', { name: title })}
          onClick={onOpen}
          className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {avatar}
        </button>
      ) : (
        avatar
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* Why wrap: at the panel's narrowest the actions drop under the name rather than cut it. */}
        <div className="flex min-w-0 flex-wrap items-start gap-1.5">
          <h2
            data-agent-home-title=""
            className="max-w-full line-clamp-2 break-words text-[13px] font-semibold text-foreground"
          >
            {onOpen ? (
              <button
                type="button"
                data-agent-home-open="name"
                data-agent-home-name=""
                onClick={onOpen}
                className="rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {title}
              </button>
            ) : (
              <span data-agent-home-name="">{title}</span>
            )}
            {ticket ? (
              <span
                data-agent-home-ticket=""
                className="ml-1.5 font-mono text-[11.5px] font-normal text-muted-foreground"
              >
                {ticket}
              </span>
            ) : null}
          </h2>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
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
                  <Settings2 className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{settingsLabel}</TooltipContent>
            </Tooltip>
          </div>
        </div>
        <p
          data-agent-home-line=""
          className={cn(
            'break-words text-xs',
            lineAsks ? 'text-agent-question-text' : 'text-muted-foreground'
          )}
        >
          {line}
        </p>
        <p
          data-agent-home-meta=""
          className="line-clamp-2 break-words text-[11px] text-muted-foreground"
        >
          {project ? `${project} · ` : null}
          {teamHostText(facts.host, localHostName)}
          {model ? (
            <>
              {' · '}
              <span data-team-model="">{model}</span>
            </>
          ) : null}
          {steward ? (
            <>
              {' '}
              <span data-team-steward-mark="" className="font-mono text-foreground/80">
                {steward}
              </span>
            </>
          ) : null}
          {meta
            .filter((part): part is string => Boolean(part))
            .map((part) => ` · ${part}`)
            .join('')}
        </p>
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
