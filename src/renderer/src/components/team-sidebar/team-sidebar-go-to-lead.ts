import type { TeamSidebarLeadRow } from './team-sidebar-leads'

/**
 * Where Go to lead lands: from a lead, the next one in the Leads order (wrapping); otherwise the open
 * project's lead, else one that needs the owner, else the most recently started (owner, ORCA-1652).
 */
export function goToLeadTarget(
  rows: readonly TeamSidebarLeadRow[],
  selectedPaneKey: string | null,
  needsOwner: (row: TeamSidebarLeadRow) => boolean
): TeamSidebarLeadRow | null {
  if (rows.length === 0) {
    return null
  }
  const at = selectedPaneKey ? rows.findIndex((row) => row.paneKey === selectedPaneKey) : -1
  if (at >= 0) {
    return rows[(at + 1) % rows.length]
  }
  let recent: TeamSidebarLeadRow | null = null
  for (const row of rows) {
    if (row.since !== null && (recent?.since ?? -Infinity) < row.since) {
      recent = row
    }
  }
  return rows.find((row) => row.current) ?? rows.find(needsOwner) ?? recent ?? rows[0]
}
