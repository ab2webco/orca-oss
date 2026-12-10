/**
 * The homes the right sidebar's Team tab left behind (ORCA-1652): the left Team view, the lead's
 * and a member's Home in the right sidebar, and Settings › Orchestration › Team hosts.
 */

import type { Locator, Page } from '@stablyai/playwright-test'
import { expect } from '@stablyai/playwright-test'

export const rightSidebar = (page: Page): Locator => page.locator('[data-right-sidebar-root]')
export const teamView = (page: Page): Locator => page.locator('[data-team-sidebar]')
export const agentHome = (page: Page): Locator => rightSidebar(page).locator('[data-agent-home]')
export const homeSection = (page: Page, id: string): Locator =>
  agentHome(page).locator(`[data-agent-home-section="${id}"]`)
export const needsYou = (page: Page): Locator => homeSection(page, 'needs-you')
/** The Needs you heading's count: the person's questions plus the members waiting on them. */
export const needsYouCount = (page: Page): Locator => needsYou(page).locator('h3 .tabular-nums')
/** The Team rail entry's badge: this project's questions for the person, as the Inbox tab counted. */
export const teamRailBadge = (page: Page): Locator =>
  page.locator('[data-team-sidebar-rail] [data-team-rail="team"] [data-team-rail-badge]')
/** The lead Home's Answered list, opened: it starts folded. */
export async function openAnswered(page: Page): Promise<Locator> {
  const list = agentHome(page).locator('[data-agent-home-answered]')
  if ((await list.getAttribute('data-state')) !== 'open') {
    await list.locator('> button').click()
  }
  await expect(list).toHaveAttribute('data-state', 'open')
  return list
}
/** Every agent row on the left, lead and members, optionally narrowed to the ones with `text`. */
export const teamRows = (page: Page, text?: string | RegExp): Locator => {
  const rows = teamView(page).locator('[data-team-sidebar-agent]')
  return text === undefined ? rows : rows.filter({ hasText: text })
}
/** The member rows on the left, never the lead's (its row carries the crown), optionally by text. */
export const memberRows = (page: Page, text?: string | RegExp): Locator =>
  teamRows(page, text).filter({ hasNot: page.locator('[data-game-lead-crown]') })
export const homeMembers = (page: Page, text?: string | RegExp): Locator => {
  const rows = agentHome(page).locator('[data-agent-home-member]')
  return text === undefined ? rows : rows.filter({ hasText: text })
}

const TEAM_RAIL = '[data-team-sidebar-rail] [data-team-rail="team"]'

/** Shows the left Team view; the rail entry only sets the view, so a second click is harmless. */
export async function showTeamView(page: Page): Promise<Locator> {
  await page.locator(TEAM_RAIL).click()
  await expect(teamView(page)).toBeVisible()
  return teamView(page)
}

/** The role of the Home on screen now, or null when none is mounted. */
async function shownHomeRole(page: Page): Promise<string | null> {
  return (await agentHome(page).count()) === 1
    ? agentHome(page).getAttribute('data-agent-home-role')
    : null
}

/**
 * Opens the lead's Home: from a member's Home by its Back, else from its row on the left. With
 * several leads the left lists them first and marks this project's as current; with one, the lead
 * is the team's first row. Why Back first: a narrow window lays the right sidebar over the left.
 */
export async function openLeadHome(
  page: Page,
  options: { timeout?: number } = {}
): Promise<Locator> {
  const timeout = options.timeout ?? 90_000
  const role = await shownHomeRole(page)
  if (role === 'member') {
    await agentHome(page).locator('[data-agent-home-back]').click()
    await expect(agentHome(page)).toHaveAttribute('data-agent-home-role', 'lead', { timeout })
    return agentHome(page)
  }
  if (role === 'lead') {
    // Why: with the left sidebar collapsed, the lead Home the lead's start opened is the only way in.
    if (!(await page.locator(TEAM_RAIL).isVisible())) {
      return agentHome(page)
    }
    // Why: with one lead the Home on screen is its own, and a narrow window lays it over the left.
    if ((await (await showTeamView(page)).locator('[data-team-sidebar-lead]').count()) === 0) {
      return agentHome(page)
    }
  }
  const left = await showTeamView(page)
  const row = left
    .locator('[data-team-sidebar-lead][data-current="true"]')
    .or(left.locator('[data-team-sidebar-agent]'))
    .first()
  await expect(row).toBeVisible({ timeout })
  await row.click()
  await expect(agentHome(page)).toHaveAttribute('data-agent-home-role', 'lead', { timeout })
  return agentHome(page)
}

/**
 * Opens a member's Home by pane key or by text on its row: from the lead Home's member row when
 * that Home is on screen, else from its row on the left.
 */
export async function openMemberHome(
  page: Page,
  member: { paneKey: string } | { text: string | RegExp },
  options: { timeout?: number } = {}
): Promise<Locator> {
  const timeout = options.timeout ?? 90_000
  if ((await shownHomeRole(page)) === 'lead') {
    const inHome =
      'paneKey' in member
        ? agentHome(page).locator(`[data-agent-home-member="${member.paneKey}"]`)
        : homeMembers(page, member.text)
    if ((await inHome.count()) === 1) {
      await inHome.click()
      await expect(agentHome(page)).toHaveAttribute('data-agent-home-role', 'member', { timeout })
      return agentHome(page)
    }
  }
  const left = await showTeamView(page)
  const row =
    'paneKey' in member
      ? left.locator(`[data-team-sidebar-agent="${member.paneKey}"]`)
      : memberRows(page, member.text)
  await expect(row).toHaveCount(1, { timeout })
  await row.click()
  await expect(agentHome(page)).toHaveAttribute('data-agent-home-role', 'member', { timeout })
  return agentHome(page)
}

/** Opens the lead's Home and returns its Needs you section, where every question for the person lives. */
export async function openLeadNeedsYou(
  page: Page,
  options: { timeout?: number } = {}
): Promise<{ home: Locator; needsYou: Locator }> {
  const home = await openLeadHome(page, options)
  return { home, needsYou: needsYou(page) }
}

/**
 * The lead Home's scene at its full height: the band starts as a compact strip, so anything that
 * reads the scene's floors or seats opens it first.
 */
export async function expandHomeScene(page: Page): Promise<Locator> {
  const toggle = agentHome(page).locator('[data-agent-home-scene-toggle]')
  await expect(toggle).toBeVisible({ timeout: 60_000 })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click()
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  return agentHome(page).locator('[data-team-scene]')
}

/** Opens Settings › Orchestration › Team hosts, where the Machines board now lives. */
export async function openTeamHosts(page: Page): Promise<Locator> {
  await page.evaluate(() => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'orchestration', repoId: null, sectionId: 'team-hosts' })
    state.openSettingsPage()
  })
  const section = page.locator('[data-settings-section="team-hosts"]')
  await expect(section).toBeVisible({ timeout: 60_000 })
  return section
}

/** The advisor's mark in the lead Home's header; its line reads in the mark's tooltip (ORCA-1652). */
export const advisorMark = (page: Page): Locator =>
  agentHome(page).locator('[data-agent-home-advisor]')

/** Hovers the advisor's mark and returns its tooltip, which holds the mark's label and the line. */
export async function hoverAdvisor(page: Page): Promise<Locator> {
  await advisorMark(page).hover()
  const tip = page.locator('[data-slot="tooltip-content"]').filter({ hasText: 'advisor' })
  await expect(tip).toBeVisible()
  return tip
}

/** The lead header's actions menu trigger ("All actions"); the orca.yaml and Orca actions live there. */
export const actionsMenuTrigger = (page: Page): Locator =>
  agentHome(page).locator('[data-agent-home-menu-slot] button')

/** Opens the lead header's actions menu and returns it; its rows are menuitems. */
export async function openActionsMenu(page: Page): Promise<Locator> {
  await actionsMenuTrigger(page).click()
  const menu = page.locator('[role="menu"]').filter({ has: page.locator('input[type="search"]') })
  await expect(menu).toBeVisible()
  return menu
}

/** Closes the actions menu with Escape, as a person does. */
export async function closeActionsMenu(page: Page): Promise<void> {
  // Why on its search box: a run can move focus to the lead's pane, which would take the Escape.
  await page
    .locator('[role="menu"]')
    .filter({ has: page.locator('input[type="search"]') })
    .locator('input[type="search"]')
    .press('Escape')
  await expect(
    page.locator('[role="menu"]').filter({ has: page.locator('input[type="search"]') })
  ).toHaveCount(0)
}
