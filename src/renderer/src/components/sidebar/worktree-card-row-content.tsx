import React, { useMemo } from 'react'
import { useAppStore } from '@/store'
import { useNow } from '@/components/dashboard/useNow'
import { WorktreeCardTeamMembers } from '@/components/team-sidebar/team-lead-members'
import { SidebarTeamFaces } from '@/components/team-sidebar/agent-face-painter'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { WorktreeCardParentContent } from './worktree-card-parent-content'
import type { WorktreeCardPresentation } from './worktree-card-presentation'
import type { WorktreeCardController } from './use-worktree-card-controller'
import {
  SidebarTeamChildContext,
  useSidebarTeamRosterStore,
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
import { WorktreeCardLeadContent } from './worktree-card-lead-content'
import type { TeamSidebarLeadRow } from '@/components/team-sidebar/team-sidebar-leads'
import { useLeadHomeVisible } from '@/components/team-sidebar/team-sidebar-lead-home'
import { openTeamSidebarHome } from '@/components/team-sidebar/team-sidebar-follow'
import { useTeamSidebarStore } from '@/components/team-sidebar/team-sidebar-store'

/** The lead's or a member's card reads as V30's agent row, a freed member's as its delivery. */
export function WorktreeCardRowContent({
  card,
  row,
  child = false,
  delivered = null,
  solo = null,
  lead = null,
  presentation
}: {
  card: WorktreeCardController
  row: SidebarTeamRow | null
  child?: boolean
  delivered?: DeliveredView | null
  /** The worktree's one live agent, drawn as V30's soloRow. */
  solo?: SidebarSoloAgent | null
  /** Another project's lead registered in this worktree. */
  lead?: TeamSidebarLeadRow | null
  presentation: WorktreeCardPresentation
}): React.JSX.Element {
  if (row) {
    return <WorktreeCardTeamContent row={row} child={child} ports={card.workspacePorts} />
  }
  if (lead) {
    return <WorktreeCardLeadContent row={lead} />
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
  const localHostName = useLocalHostName()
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
  const isLead = row.role === 'lead'
  const selected = useTeamSidebarStore(
    (s) =>
      isLead &&
      s.selection !== null &&
      s.selection.kind !== 'project' &&
      s.selection.paneKey === row.card.paneKey
  )
  // Why only a plain click: Cmd, Ctrl and Shift keep selecting cards, as on any other card.
  const openHome = isLead
    ? (event: React.MouseEvent): void => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
          openTeamSidebarHome({
            kind: 'lead',
            paneKey: row.card.paneKey,
            worktreeId: row.card.worktreeId
          })
        }
      }
    : undefined
  return (
    <div
      className="flex w-full min-w-0 flex-col"
      data-worktree-card-team-content=""
      // Why the Team view's marks: the lead's card row is the team's lead row in the one list.
      data-team-sidebar-agent={isLead ? row.card.paneKey : undefined}
      data-current={selected ? 'true' : undefined}
      onClick={openHome}
    >
      <SidebarTeamFaces>
        <SidebarTeamAgentRow
          row={row}
          look={look}
          showPr={showPr}
          now={now}
          since={since}
          child={child}
          lines={lines}
        />
      </SidebarTeamFaces>
    </div>
  )
}

/** The lead's members by host and its queue nest in its card, the one list's team (ORCA-1783); delivered members stay listed. */
export function WorktreeCardTeamChildren({
  card
}: {
  card: WorktreeCardController
}): React.JSX.Element | null {
  const { lineageChildren } = card
  const delivered = useSidebarDeliveredStore((s) => s.delivered)
  const team = useSidebarTeamRosterStore((s) =>
    s.team?.lead.worktreeId === card.worktree.id ? s.team : null
  )
  // Why the roster, not the lineage: a member on a paired host has no worktree card here.
  const { freed } = splitTeamChildren(lineageChildren, delivered)
  if (!team && freed.length === 0) {
    return null
  }
  return (
    <SidebarTeamChildContext.Provider value>
      <div
        data-sidebar-team-children=""
        className="mt-px ml-[3px] w-[calc(100%-3px)] [&>[role=option]]:pl-0!"
      >
        {team ? <WorktreeCardTeamMembers team={team} /> : null}
        {freed.length > 0 ? (
          <SidebarDeliveredGroup leadWorktreeId={card.worktree.id} rows={freed} />
        ) : null}
      </div>
    </SidebarTeamChildContext.Provider>
  )
}
