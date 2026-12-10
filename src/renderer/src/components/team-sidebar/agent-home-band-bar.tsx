import React, { useState } from 'react'
import { ChevronDown, Ellipsis, Gamepad2, Sparkles } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Progress } from '@/components/ui/progress'
import { TeamArcadeSection } from '@/components/team-panel/TeamArcadeSection'
import { useTeamArcadeActions } from '@/components/team-panel/use-team-arcade-actions'
import { withGamePanelField, type GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

/** The scene's compact height on the lead's Home: the lead's own floor, as floor 1 sits at the bottom. */
export const AGENT_HOME_SCENE_HEIGHT = 120

function savedPlaysText(count: number): string {
  return count === 1
    ? translate('teamPanel.arcade.savedOne', '1 saved play')
    : translate('teamPanel.arcade.savedMany', '{{count}} saved plays', { count })
}

/** This machine's look for the project, written where Settings writes it. */
function useSetProjectLook(repoId: string): (look: GamePanelLook) => void {
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  return (look) => {
    const local = settings?.orchestratorGameProjects?.[repoId]
    void updateSettings({
      orchestratorGameProjects: {
        ...settings?.orchestratorGameProjects,
        [repoId]: withGamePanelField(local, 'look', look)
      }
    })
  }
}

/**
 * The band's own row on the lead's Home: the team's level, the way to open or shrink the scene, and a
 * menu for the look and a saved play, which the Team tab's header and arcade row carried (ORCA-1652).
 */
export function AgentHomeBandBar({
  team,
  look,
  expanded,
  onToggle
}: {
  team: TeamPanelGameModel
  look: Extract<GamePanelLook, 'game' | 'display'>
  expanded: boolean
  onToggle: () => void
}): React.JSX.Element {
  const setLook = useSetProjectLook(team.repoId)
  const arcadeActions = useTeamArcadeActions(team)
  const [busy, setBusy] = useState(false)
  const credits = team.arcade?.credits ?? 0
  const menuLabel = translate('teamSidebar.agent.bandMenu', 'Scene options')
  const toggleLabel = expanded
    ? translate('teamSidebar.agent.sceneLess', 'Show less of the office')
    : translate('teamSidebar.agent.sceneMore', 'Show the whole office')
  const play = async (): Promise<void> => {
    if (!arcadeActions || busy) {
      return
    }
    setBusy(true)
    try {
      await arcadeActions.play()
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div data-agent-home-band-bar="" className="flex shrink-0 items-center gap-1.5 px-3 py-1.5">
        {look === 'game' && team.xp ? (
          <div
            data-agent-home-xp=""
            className="flex min-w-0 flex-1 items-center gap-2"
            title={translate(
              'teamSidebar.agent.levelProgress',
              '{{into}} of {{need}} XP to the next level',
              { into: team.xp.into, need: team.xp.need }
            )}
          >
            <span className="flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums text-foreground">
              <Sparkles aria-hidden className="size-3.5 text-muted-foreground" />
              {translate('teamSidebar.agent.level', 'Lv {{level}}', { level: team.xp.level })}
            </span>
            <Progress
              aria-label={translate('teamSidebar.agent.levelBar', 'Progress to the next level')}
              value={team.xp.need > 0 ? Math.min(100, (team.xp.into / team.xp.need) * 100) : 0}
              className="h-1.5 w-16 shrink-0 bg-muted"
            />
            <span className="min-w-0 truncate text-[11px] tabular-nums text-muted-foreground">
              {translate('teamSidebar.agent.levelNext', '{{left}} XP to Lv {{next}}', {
                left: Math.max(0, team.xp.need - team.xp.into),
                next: team.xp.level + 1
              })}
            </span>
          </div>
        ) : (
          <span className="flex-1" />
        )}
        {look === 'game' ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-agent-home-scene-toggle=""
            aria-expanded={expanded}
            aria-label={toggleLabel}
            title={toggleLabel}
            onClick={onToggle}
            className="text-muted-foreground"
          >
            <ChevronDown
              className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
            />
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-agent-home-band-menu=""
              aria-label={menuLabel}
              className="text-muted-foreground"
            >
              <Ellipsis className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuRadioGroup
              value={look}
              onValueChange={(value) => setLook(value as GamePanelLook)}
            >
              <DropdownMenuRadioItem value="game">
                {translate('teamSidebar.agent.lookScene', 'Scene')}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="display">
                {translate('teamSidebar.agent.lookDisplay', 'Display')}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            {arcadeActions && credits > 0 ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  data-agent-home-play=""
                  disabled={busy}
                  onSelect={() => void play()}
                >
                  <Gamepad2 className="size-3.5" />
                  {translate('teamPanel.arcade.play', 'Play')}
                  <span className="ml-auto text-[11px] text-muted-foreground">
                    {savedPlaysText(credits)}
                  </span>
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {/* Why only the offer: a kept play is the menu's Play; a fresh win still asks Play or Keep. */}
      {look === 'game' && team.arcade && team.arcade.offerLabel !== null && arcadeActions ? (
        <TeamArcadeSection arcade={team.arcade} actions={arcadeActions} />
      ) : null}
    </>
  )
}
