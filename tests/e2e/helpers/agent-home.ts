/**
 * The homes the right sidebar's Team tab left behind (ORCA-1652): the left Team view, the lead's
 * and a member's Home in the right sidebar, and the Machines rail page.
 */

import type { Locator, Page } from '@stablyai/playwright-test'
import { expect } from '@stablyai/playwright-test'
import { clickWithoutFrameDependency } from './frame-independent-ui'

export const rightSidebar = (page: Page): Locator => page.locator('[data-right-sidebar-root]')
export const teamView = (page: Page): Locator => page.locator('[data-team-sidebar]')
export const agentHome = (page: Page): Locator => rightSidebar(page).locator('[data-agent-home]')
export const homeSection = (page: Page, id: string): Locator =>
  agentHome(page).locator(`[data-agent-home-section="${id}"]`)
/** Bandeja, the right-sidebar tab that is the one home of questions and messages (ORCA-1652). */
export const teamInbox = (page: Page): Locator => rightSidebar(page).locator('[data-team-inbox]')
/** Bandeja's Pending: every question for the person and every member waiting on an answer. */
export const needsYou = (page: Page): Locator =>
  teamInbox(page).locator('[data-team-inbox-part="pending"]')
/** Pending's count on its sub-tab: the person's questions plus the members waiting on them. */
export const needsYouCount = (page: Page): Locator =>
  teamInbox(page).locator('[data-team-inbox-tab="pending"] .tabular-nums')
/** The one list's rail badge: this project's questions for the person, as the Inbox tab counted. */
export const teamRailBadge = (page: Page): Locator =>
  page.locator('[data-team-sidebar-rail] [data-team-rail="workspaces"] [data-team-rail-badge]')
/** Opens Bandeja on one of its parts and returns that part. */
export async function openTeamInbox(
  page: Page,
  part: 'pending' | 'messages' | 'answered' = 'pending'
): Promise<Locator> {
  await rightSidebar(page).locator('[data-right-sidebar-tab="agent-inbox"]').click()
  await teamInbox(page).locator(`[data-team-inbox-tab="${part}"]`).click()
  const shown = teamInbox(page).locator(`[data-team-inbox-part="${part}"]`)
  await expect(shown).toBeVisible()
  return shown
}
/**
 * How far the box that scrolls `inside` overflows, across and down: Bandeja scrolls its list in its
 * own box under the tabs, so the sidebar root never does.
 */
export async function scrollBoxOverflow(inside: Locator): Promise<{ x: number; y: number }> {
  return inside.evaluate((node) => {
    let box: HTMLElement | null = node instanceof HTMLElement ? node : null
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) {
      box = box.parentElement
    }
    if (!box) {
      throw new Error('nothing scrolls around this element')
    }
    return { x: box.scrollWidth - box.clientWidth, y: box.scrollHeight - box.clientHeight }
  })
}
/** Opens the PRs tab, the team's one home of its pull requests and merge queue (ORCA-1652). */
export async function openTeamPrs(page: Page): Promise<Locator> {
  await rightSidebar(page).locator('[data-right-sidebar-tab="agent-prs"]').click()
  const prs = rightSidebar(page).locator('[data-team-prs]')
  await expect(prs).toBeVisible()
  return prs
}
/** Bandeja's Answered, opened. */
export async function openAnswered(page: Page): Promise<Locator> {
  return openTeamInbox(page, 'answered')
}
/**
 * A team's rows in the one list: its members, and its lead, whose row is its workspace card's or,
 * when that workspace is not listed here, one atop the list (ORCA-1783). Why the wrapper only: the
 * lead's card wraps its row, so matching the row too counted the lead twice.
 */
export const TEAM_ROW = '[data-team-sidebar-agent]'
/** Every agent row on the left, lead and members, optionally narrowed to the ones with `text`. */
export const teamRows = (page: Page, text?: string | RegExp): Locator => {
  const rows = teamView(page).locator(TEAM_ROW)
  return text === undefined ? rows : rows.filter({ hasText: text })
}
/** The member rows on the left, never the lead's (its row carries the crown), optionally by text. */
export const memberRows = (page: Page, text?: string | RegExp): Locator =>
  teamRows(page, text).filter({ hasNot: page.locator('[data-game-lead-crown]') })
export const homeMembers = (page: Page, text?: string | RegExp): Locator => {
  const rows = agentHome(page).locator('[data-agent-home-member]')
  return text === undefined ? rows : rows.filter({ hasText: text })
}

// Why Workspaces: the team lives in the one list, which has the rail's only list entry (ORCA-1783).
const TEAM_RAIL = '[data-team-sidebar-rail] [data-team-rail="workspaces"]'

/** Shows the one list with its team; the rail entry only sets the view, so a second click is harmless. */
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
 * The role of the Home on screen, after going back to the right sidebar's Home tab when Bandeja or
 * PRs hides it. Why: with the left sidebar collapsed that tab is the person's only way back.
 */
async function homeRoleViaTab(page: Page): Promise<string | null> {
  const role = await shownHomeRole(page)
  const tab = rightSidebar(page).locator('[data-right-sidebar-tab="agent"]')
  // Why the store: a closed right sidebar keeps its tab strip mounted under the title bar.
  const open = await page.evaluate(() => window.__store!.getState().rightSidebarOpen)
  if (role !== null || !open || !(await tab.isVisible())) {
    return role
  }
  await tab.click()
  // Why tolerant: with nobody selected the tab shows a note, not a Home; the left is then the way in.
  return expect(agentHome(page))
    .toHaveAttribute('data-agent-home-role', /lead|member/, { timeout: 10_000 })
    .then(
      () => shownHomeRole(page),
      () => null
    )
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
  const role = await homeRoleViaTab(page)
  if (role === 'member') {
    // Why no frame wait: the never-shown Linux E2E window may paint no frame for Playwright's
    // stability check (seen on CI: 30 s on a resolved, enabled Back).
    await clickWithoutFrameDependency(agentHome(page).locator('[data-agent-home-back]'), page)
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
  if ((await homeRoleViaTab(page)) === 'lead') {
    const inHome =
      'paneKey' in member
        ? agentHome(page).locator(`[data-agent-home-member="${member.paneKey}"]`)
        : homeMembers(page, member.text)
    if ((await inHome.count()) === 1) {
      // Why the icon: a Team now card only expands on click; its Home opens from its icon.
      if ((await inHome.getAttribute('data-expanded')) !== 'true') {
        await inHome.locator('[data-agent-home-row-toggle]').click()
      }
      await inHome.locator('[data-agent-home-open-home]').click()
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

/** Opens the lead and its Bandeja's Pending, where every question for the person lives. */
export async function openLeadNeedsYou(
  page: Page,
  options: { timeout?: number } = {}
): Promise<{ home: Locator; needsYou: Locator }> {
  const home = await openLeadHome(page, options)
  return { home, needsYou: await openTeamInbox(page, 'pending') }
}

/**
 * The lead Home's scene at its full height: the band starts as a compact strip, so anything that
 * reads the scene's floors or seats opens it first.
 */
export async function expandHomeScene(
  page: Page,
  // Why the caller says: a team's scene draws a single stage until its machines arrive, then a
  // building with a grip; only the caller knows which one it waits for.
  options: { floors?: boolean } = {}
): Promise<Locator> {
  const scene = agentHome(page).locator('[data-team-scene]')
  await expect(scene).toBeVisible({ timeout: 60_000 })
  // Why End on the grip: the Home's scene is sized by dragging its bottom edge (owner, 2026-12-10);
  // a single stage has no grip and already draws whole.
  const grip = agentHome(page).locator('[data-team-building-resize]')
  if (options.floors) {
    await expect(grip).toBeVisible({ timeout: 90_000 })
  }
  if ((await grip.count()) > 0) {
    await grip.press('End')
    await expect(grip).toHaveAttribute('aria-valuenow', (await grip.getAttribute('aria-valuemax'))!)
  }
  return scene
}

const MACHINES_RAIL = '[data-team-sidebar-rail] [data-team-rail="machines"]'

/** Opens the Machines rail page, the one home of the hosts board (ORCA-1652). */
export async function openTeamHosts(page: Page): Promise<Locator> {
  await page.evaluate(() => window.__store!.getState().setSidebarOpen(true))
  await page.locator(MACHINES_RAIL).click()
  const machines = page.locator('[data-team-machines-page]')
  await expect(machines).toBeVisible({ timeout: 60_000 })
  return machines
}

/** Leaves the Machines page for the Team view, so the next open draws the board afresh. */
export async function closeTeamHosts(page: Page): Promise<void> {
  await page.locator(TEAM_RAIL).click()
  await expect(page.locator('[data-team-machines-page]')).toHaveCount(0)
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
