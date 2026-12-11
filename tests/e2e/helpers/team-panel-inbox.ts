import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { emitCodexHookStatus, readHookEndpoint } from './agent-hook-endpoint'
import { openLeadNeedsYou, rightSidebar, teamRailBadge } from './agent-home'

/** The right sidebar holding Bandeja, its Pending part and the Team rail's count (ORCA-1652). */
export type TeamInbox = { home: Locator; needsYou: Locator; count: Locator }

/**
 * Posts the lead pane's agent row the way Orca's hooks do. The Team panel finds its lead through
 * that row, and a pane without a real agent never posts one.
 */
export async function postLeadAgentRow(
  electronApp: ElectronApplication,
  lead: { paneKey: string; worktreeId: string }
): Promise<void> {
  const endpoint = await readHookEndpoint(electronApp)
  await emitCodexHookStatus(endpoint, { ...lead, state: 'working', prompt: 'Lead the team' })
}

/** Opens the lead's Bandeja on Pending, where every question for the person lives (ORCA-1652). */
export async function openTeamInbox(page: Page): Promise<TeamInbox> {
  const { needsYou } = await openLeadNeedsYou(page)
  // Why the whole sidebar: Bandeja's parts and threads live in its tab, not on the Home it hides.
  return { home: rightSidebar(page), needsYou, count: teamRailBadge(page) }
}
