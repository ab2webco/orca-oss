import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { emitCodexHookStatus, readHookEndpoint } from './agent-hook-endpoint'
import { openLeadNeedsYou, teamRailBadge } from './agent-home'

/** The lead's Home, its Needs you section and the Team rail's count: the Inbox tab's three parts. */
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

/** Opens the lead's Home on its Needs you, where every question for the person lives (ORCA-1652). */
export async function openTeamInbox(page: Page): Promise<TeamInbox> {
  const { home, needsYou } = await openLeadNeedsYou(page)
  return { home, needsYou, count: teamRailBadge(page) }
}
