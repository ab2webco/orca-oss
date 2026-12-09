/**
 * Invariant: the project's Agent Teams game page offers the scene's themes in a Theme row, stores a
 * pick for this machine, and under an orca.yaml theme greys out Day rotation and says why, at the
 * window's 600 px floor, launch and widest widths in both themes.
 * Needs E2E: the row reads the project's orca.yaml through the real Settings page.
 */

import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'

// Why serial: every worker opens the one seeded repo, so the orca.yaml test must not overlap the other.
test.describe.configure({ mode: 'serial' })

test.afterEach(({ testRepoPath }) => {
  rmSync(join(testRepoPath, 'orca.yaml'), { force: true })
})

/** Settings is a full page, so its widths are the window's: the 600px floor, launch, and widest. */
async function settingsWidths(
  app: ElectronApplication,
  page: Page
): Promise<{ name: string; width: number }[]> {
  const launched = await page.evaluate(() => window.innerWidth)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(4000, 900))
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeGreaterThan(launched)
  const widest = await page.evaluate(() => window.innerWidth)
  return [
    { name: 'min', width: 600 },
    { name: 'default', width: launched },
    { name: 'max', width: widest }
  ]
}

async function openProjectGame(page: Page, repoId: string): Promise<Locator> {
  await page.evaluate((id) => {
    const state = window.__store!.getState()
    state.closeSettingsPage()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'repo', repoId: id, sectionId: `repo-${id}-game` })
    state.openSettingsPage()
  }, repoId)
  const section = page.locator(`[id="repo-${repoId}-game"]`)
  await expect(section).toBeVisible({ timeout: 15_000 })
  return section
}

async function shoot(
  app: ElectronApplication,
  page: Page,
  testInfo: TestInfo,
  widths: { name: string; width: number }[],
  state: string,
  target: Locator,
  openMenu?: Locator
): Promise<void> {
  for (const theme of THEMES) {
    await setTheme(page, theme)
    for (const { name, width } of widths) {
      await setWindowWidth(app, page, width)
      await target.evaluate((node) => node.scrollIntoView({ block: 'center' }))
      // Why the row's own edges: a control past the card edge passes an overlap check.
      const row = await target.boundingBox()
      const control = await target.getByRole('combobox', { name: 'Theme' }).boundingBox()
      expect(row && control, 'the row and its control are laid out').toBeTruthy()
      expect(control!.x).toBeGreaterThanOrEqual(row!.x - 1)
      expect(control!.x + control!.width).toBeLessThanOrEqual(row!.x + row!.width + 1)
      // Why after measuring: an open Select hides the rest of the page from role queries.
      if (openMenu) {
        await openMenu.click()
        await expect(page.getByRole('listbox')).toBeVisible()
      }
      await page.screenshot({
        path: testInfo.outputPath(`scene-theme-${state}-${name}-${theme}.png`),
        animations: 'disabled'
      })
      if (openMenu) {
        await page.keyboard.press('Escape')
        await expect(page.getByRole('listbox')).toHaveCount(0)
      }
    }
  }
}

async function seededRepo(page: Page): Promise<{ id: string; path: string }> {
  const repo = await page.evaluate(() => {
    const first = window.__store!.getState().repos[0]
    return first ? { id: first.id, path: first.path } : null
  })
  expect(repo, 'the harness seeds one repo').not.toBeNull()
  return repo as { id: string; path: string }
}

/** Why a row two levels up: SettingsRow wraps its control in one div, and Radix Select adds none. */
const themeRowOf = (section: Locator): Locator =>
  section.getByRole('combobox', { name: 'Theme' }).locator('xpath=../..')

test("the Theme row offers the scene's themes and stores a pick for this machine", async ({
  electronApp,
  orcaPage
}, testInfo: TestInfo) => {
  test.setTimeout(300_000)
  await waitForSessionReady(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  const { id: repoId } = await seededRepo(orcaPage)
  const widths = await settingsWidths(electronApp, orcaPage)
  const savedTheme = (): Promise<string | undefined> =>
    orcaPage.evaluate(
      async (id) =>
        (
          (await window.api.settings.get()) as {
            orchestratorGameProjects?: Record<string, { sceneTheme?: string }>
          }
        ).orchestratorGameProjects?.[id]?.sceneTheme,
      repoId
    )

  const section = await openProjectGame(orcaPage, repoId)
  const select = section.getByRole('combobox', { name: 'Theme' })
  await expect(select).toBeVisible({ timeout: 15_000 })
  await expect(select).toHaveText('Day rotation (default)')
  await expect(section.getByText('Day rotation · default')).toBeVisible()
  await shoot(electronApp, orcaPage, testInfo, widths, 'rotation', themeRowOf(section))

  await select.click()
  await orcaPage.getByRole('option', { name: 'Autumn' }).click()
  await expect.poll(savedTheme).toBe('Autumn')
  await expect(section.getByText('Autumn · this machine')).toBeVisible()
  await shoot(electronApp, orcaPage, testInfo, widths, 'autumn-local', themeRowOf(section))

  await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
})

// Why its own test: Settings reads orca.yaml when the project's page first loads, not on reopen.
test("orca.yaml's theme greys out Day rotation in the Theme row and says why", async ({
  electronApp,
  orcaPage,
  testRepoPath
}, testInfo: TestInfo) => {
  test.setTimeout(300_000)
  writeFileSync(join(testRepoPath, 'orca.yaml'), 'orchestratorGame:\n  sceneTheme: Frost\n')
  await waitForSessionReady(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  const { id: repoId } = await seededRepo(orcaPage)
  const widths = await settingsWidths(electronApp, orcaPage)
  const section = await openProjectGame(orcaPage, repoId)
  const pinned = section.getByRole('combobox', { name: 'Theme' })
  await expect(pinned).toHaveText('Frost', { timeout: 15_000 })
  await expect(
    section.getByText(
      "Day rotation is off because orca.yaml commits Frost for everyone on this project; Settings can't store the rotation over it."
    )
  ).toBeVisible()
  await pinned.click()
  await expect(orcaPage.getByRole('option', { name: 'Day rotation (default)' })).toHaveAttribute(
    'data-disabled',
    ''
  )
  await orcaPage.keyboard.press('Escape')
  await shoot(electronApp, orcaPage, testInfo, widths, 'yaml-frost', themeRowOf(section))
  await shoot(
    electronApp,
    orcaPage,
    testInfo,
    widths,
    'yaml-frost-menu',
    themeRowOf(section),
    pinned
  )
  await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
})
