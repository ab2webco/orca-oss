import type { Locator, Page } from '@stablyai/playwright-test'
import { expect } from './orca-app'

/** Opens the rail's More menu, where plugin pages and the agent dashboard live (ORCA-1652). */
export async function openRailMore(page: Page): Promise<Locator> {
  const menu = page.locator('[data-team-rail-more]')
  if ((await menu.count()) === 0) {
    await page.locator('[data-team-rail="more"]').click()
  }
  await expect(menu).toBeVisible({ timeout: 15_000 })
  return menu
}

/** A view off the rail inside the open More menu, such as a plugin page; choosing it closes the menu. */
export async function railMoreEntry(page: Page, name: string | RegExp): Promise<Locator> {
  const menu = await openRailMore(page)
  return typeof name === 'string'
    ? menu.getByRole('menuitem', { name, exact: true })
    : menu.getByRole('menuitem', { name })
}
