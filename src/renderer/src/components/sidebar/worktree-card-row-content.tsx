import React, { useMemo } from 'react'
import { useAppStore } from '@/store'
import { Users } from 'lucide-react'
import { useNow } from '@/components/dashboard/useNow'
import { translate } from '@/i18n/i18n'
import { useTeamSidebarStore } from '@/components/team-sidebar/team-sidebar-store'
import { useSidebarTeamRosterHostName } from './sidebar-team-roster-host-name'
import { WorktreeCardParentContent } from './worktree-card-parent-content'
import type { WorktreeCardPresentation } from './worktree-card-presentation'
import type { WorktreeCardController } from './use-worktree-card-controller'
import {
  SidebarTeamChildContext,
  useSidebarTeamLook,
  useSidebarTeamRowSince,
  type SidebarTeamRow
} from './sidebar-team-roster'
import { SidebarTeamAgentRow } from './SidebarTeamAgentRow'
import { sidebarTeamRowLines } from './sidebar-team-row-lines'
import { SidebarDeliveredRow } from './SidebarDeliveredRow'
import { SidebarDeliveredGroup, splitTeamChildren } from './SidebarDeliveredGroup'
import { useSidebarDeliveredStore } from './sidebar-delivered-store'
import type { DeliveredView } from './use-sidebar-delivered-view'
import type { SidebarSoloAgent } from './sidebar-solo-row'
import { WorktreeCardSoloContent } from './worktree-card-solo-content'
import { useLeadHomeVisible } from '@/components/team-sidebar/team-sidebar-lead-home'

/** The lead's or a member's card reads as V30's agent row, a freed member's as its delivery. */
export function WorktreeCardRowContent({
  card,
  row,
  child = false,
  delivered = null,
  solo = null,
  presentation
}: {
  card: WorktreeCardController
  row: SidebarTeamRow | null
  child?: boolean
  delivered?: DeliveredView | null
  /** The worktree's one live agent, drawn as V30's soloRow. */
  solo?: SidebarSoloAgent | null
  presentation: WorktreeCardPresentation
}): React.JSX.Element {
  if (row) {
    return <WorktreeCardTeamContent row={row} child={child} ports={card.workspacePorts} />
  }
  if (solo) {
    return <WorktreeCardSoloContent card={card} solo={solo} />
  }
  return delivered ? (
    <WorktreeCardDeliveredContent view={delivered} />
  ) : (
    <WorktreeCardParentContent card={card} presentation={presentation} />
  )
}

function WorktreeCardDeliveredContent({ view }: { view: DeliveredView }): React.JSX.Element {
  const now = useNow(30_000)
  return (
    <div className="flex w-full min-w-0 flex-col" data-worktree-card-team-content="">
      <SidebarDeliveredRow view={view} now={now} />
    </div>
  )
}

function WorktreeCardTeamContent({
  row,
  child,
  ports
}: {
  row: SidebarTeamRow
  child: boolean
  ports: WorktreeCardController['workspacePorts']
}): React.JSX.Element {
  const look = useSidebarTeamLook()
  const properties = useAppStore((s) => s.worktreeCardProperties)
  const showPr = properties?.includes('pr') === true
  const leadHomeOpen = useLeadHomeVisible()
  const flat = useAppStore((s) => s.groupBy !== 'repo')
  const localHostName = useSidebarTeamRosterHostName()
  const now = useNow(30_000)
  const since = useSidebarTeamRowSince(row)
  const lines = useMemo(
    () =>
      sidebarTeamRowLines(row, {
        leadHomeOpen,
        properties: properties ?? [],
        flat,
        ports: ports.map((one) => one.port),
        localHostName
      }),
    [row, leadHomeOpen, properties, flat, ports, localHostName]
  )
  return (
    <div className="flex w-full min-w-0 flex-col" data-worktree-card-team-content="">
      <SidebarTeamAgentRow
        row={row}
        look={look}
        showPr={showPr}
        now={now}
        since={since}
        child={child}
        lines={lines}
      />
    </div>
  )
}

/** The lead's members fold into one count that opens the Team view, the roster's one home (ORCA-1652); delivered members stay listed. */
export function WorktreeCardTeamChildren({
  card
}: {
  card: WorktreeCardController
}): React.JSX.Element | null {
  const { lineageChildren } = card
  const delivered = useSidebarDeliveredStore((s) => s.delivered)
  const setTeamSidebarView = useTeamSidebarStore((s) => s.setView)
  const { live, freed } = splitTeamChildren(lineageChildren, delivered)
  if (live.length === 0 && freed.length === 0) {
    return null
  }
  return (
    <SidebarTeamChildContext.Provider value>
      <div
        data-sidebar-team-children=""
        className="mt-px ml-[3px] w-[calc(100%-3px)] [&>[role=option]]:pl-0!"
      >
        {live.length > 0 ? (
          <button
            type="button"
            data-sidebar-team-count=""
            // Why stop: the count sits inside the lead's card, whose click opens the lead and whose pointer-down starts a drag.
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              setTeamSidebarView('team')
            }}
            className="flex h-6 w-full min-w-0 items-center gap-1.5 rounded-md pl-[9px] text-left text-[11.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-sidebar-ring"
          >
            <Users className="size-3 shrink-0" />
            <span className="truncate">
              {live.length === 1
                ? translate('sidebar.teamCount.one', '1 member · Team')
                : translate('sidebar.teamCount.other', '{{count}} members · Team', {
                    count: live.length
                  })}
            </span>
          </button>
        ) : null}
        {freed.length > 0 ? (
          <SidebarDeliveredGroup leadWorktreeId={card.worktree.id} rows={freed} />
        ) : null}
      </div>
    </SidebarTeamChildContext.Provider>
  )
}
