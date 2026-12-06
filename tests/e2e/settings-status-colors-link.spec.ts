/**
 * Invariant: the Agent Teams settings, global and project, each offer "Change status colors", which
 * opens Settings → Appearance at the Status colors section in view with keyboard focus on it, at
 * every width and even when Interface was collapsed (ORCA-1182, owner decision 2026-11-12).
 * Needs E2E: whether the section lands in the viewport and takes focus only exists with real layout.
 */

import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

const WIDTHS = [1440, 768, 390, 320] as const
const TARGET = 'appearance-status-colors'

async function setWindowWidth(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const window_ = BrowserWindow.getAllWindows()[0]
    window_?.setMinimumSize(320, 400)
    window_?.setSize(size, 900)
  }, width)
  await expect.poll(async () => page.evaluate(() => window.innerWidth)).toBe(width)
}

/** Opens the team page's game section and returns its Status colors button. */
async function openTeamPage(page: Page, repoId: string | null) {
  const sectionId = repoId ? `repo-${repoId}-game` : 'agents-game-panel'
  await page.evaluate(
    ({ id, section }) => {
      const store = window.__store!.getState()
      store.openSettingsTarget(
        id
          ? { pane: 'repo', repoId: id, sectionId: section }
          : { pane: 'agents', repoId: null, sectionId: section }
      )
      store.openSettingsPage()
    },
    { id: repoId, section: sectionId }
  )
  const section = page.locator(`[id="${sectionId}"]`)
  await expect(section).toBeVisible({ timeout: 15_000 })
  return section
    .locator('[data-game-row="statusColors"]')
    .getByRole('button', { name: 'Change status colors' })
}

async function pressAndLand(page: Page, repoId: string | null): Promise<void> {
  const button = await openTeamPage(page, repoId)
  await button.scrollIntoViewIfNeeded()
  await button.click()
  const target = page.locator(`[id="${TARGET}"]`)
  await expect(target).toBeInViewport()
  await expect(target).toBeFocused()
}

test('Change status colors lands on Appearance → Status colors with focus, from both team pages at every width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() => window.api.ui.set({ starNagCompleted: true }))
  const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? '')
  expect(repoId, 'the fixture seeds a repo').not.toBe('')

  for (const width of WIDTHS) {
    await setWindowWidth(electronApp, orcaPage, width)
    for (const theme of ['dark', 'light'] as const) {
      await writeSettings(orcaPage, { theme })
      for (const page of [null, repoId]) {
        await pressAndLand(orcaPage, page)
        await orcaPage.screenshot({
          path: testInfo.outputPath(`${page ? 'project' : 'global'}-${width}-${theme}.png`),
          animations: 'disabled'
        })
      }
    }
  }
})

test('Change status colors opens a collapsed Interface before it lands', async ({
  electronApp,
  orcaPage
}) => {
  test.setTimeout(120_000)
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() => window.api.ui.set({ starNagCompleted: true }))
  await setWindowWidth(electronApp, orcaPage, 1440)
  await orcaPage.evaluate(() => {
    const store = window.__store!.getState()
    store.openSettingsTarget({ pane: 'appearance', repoId: null })
    store.openSettingsPage()
  })
  const interfaceToggle = orcaPage.locator('button[aria-controls="appearance-section-interface"]')
  await expect(interfaceToggle).toHaveAttribute('aria-expanded', 'true', { timeout: 15_000 })
  await interfaceToggle.click()
  await expect(interfaceToggle).toHaveAttribute('aria-expanded', 'false')

  await pressAndLand(orcaPage, null)
  await expect(interfaceToggle).toHaveAttribute('aria-expanded', 'true')
})
