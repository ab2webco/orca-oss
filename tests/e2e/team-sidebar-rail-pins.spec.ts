/**
 * ORCA-1652: every left-rail entry can be taken off the rail or put back from More, as upstream's
 * Customize menu does; only More always stays, and the choice is saved in the person's settings.
 */
import type { Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { setTheme, THEMES } from './helpers/settings-window'
import { CAPTURE } from './helpers/team-sidebar-seed'

function railEntry(page: Page, id: string) {
  return page.locator(`[data-team-sidebar-rail] [data-team-rail="${id}"]`)
}

async function openMore(page: Page) {
  const menu = page.locator('[data-team-rail-more]')
  if (!(await menu.isVisible())) {
    await railEntry(page, 'more').click()
  }
  await expect(menu).toBeVisible()
  return menu
}

/** A theme switch closes the menu, so each theme reopens it before the picture. */
async function captureMenu(page: Page, name: string, testInfo: TestInfo) {
  if (!CAPTURE) {
    return
  }
  for (const theme of THEMES) {
    await setTheme(page, theme)
    await openMore(page)
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`${name}-${theme}.png`)
    })
  }
}

async function savedRail(page: Page) {
  return page.evaluate(async () => {
    const settings = await window.api.settings.get()
    return {
      entries: settings.railEntries ?? {},
      automations: settings.showAutomationsButton
    }
  })
}

test('rail entries come off the rail and back from More, and the choice is saved', async ({
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await expect(railEntry(orcaPage, 'team')).toBeVisible()
  await expect(railEntry(orcaPage, 'automations')).toBeVisible()
  await expect(railEntry(orcaPage, 'artifacts')).toHaveCount(0)

  await captureMenu(orcaPage, 'rail-more', testInfo)
  const menu = await openMore(orcaPage)
  for (const id of ['team', 'workspaces', 'search', 'automations', 'artifacts']) {
    await expect(menu.locator(`[data-team-rail-entry="${id}"]`), id).toBeVisible()
  }
  // The gear is the rail's foot, never an entry that can leave it (ORCA-1652).
  await expect(menu.locator('[data-team-rail-entry="settings"]')).toHaveCount(0)

  // Team and Search can leave the rail too; the menu stays open while the person chooses.
  await menu.locator('[data-team-rail-pin="team"]').click()
  await menu.locator('[data-team-rail-pin="search"]').click()
  await menu.locator('[data-team-rail-pin="automations"]').click()
  await menu.locator('[data-team-rail-pin="artifacts"]').click()
  await expect(menu).toBeVisible()
  await expect(railEntry(orcaPage, 'team')).toHaveCount(0)
  await expect(railEntry(orcaPage, 'search')).toHaveCount(0)
  await expect(railEntry(orcaPage, 'settings')).toBeVisible()
  await expect(railEntry(orcaPage, 'automations')).toHaveCount(0)
  await expect(railEntry(orcaPage, 'artifacts')).toBeVisible()
  await expect(railEntry(orcaPage, 'more')).toBeVisible()
  await expect
    .poll(() => savedRail(orcaPage))
    .toEqual({ entries: { hidden: ['team', 'search'] }, automations: false })
  await captureMenu(orcaPage, 'rail-more-customized', testInfo)

  // A view off the rail still opens from More, which then marks itself as the current place.
  await menu.locator('[data-team-rail-open="automations"]').click()
  await expect(menu).toHaveCount(0)
  await expect
    .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeView))
    .toBe('automations')
  await expect(railEntry(orcaPage, 'more')).toHaveAttribute('aria-current', 'page')

  // Putting everything back restores the default rail.
  const again = await openMore(orcaPage)
  for (const id of ['team', 'search', 'automations', 'artifacts']) {
    await again.locator(`[data-team-rail-pin="${id}"]`).click()
  }
  await expect(railEntry(orcaPage, 'team')).toBeVisible()
  await expect(railEntry(orcaPage, 'search')).toBeVisible()
  await expect(railEntry(orcaPage, 'automations')).toBeVisible()
  await expect(railEntry(orcaPage, 'artifacts')).toHaveCount(0)
  await expect
    .poll(() => savedRail(orcaPage))
    .toEqual({ entries: { hidden: [] }, automations: true })
})
