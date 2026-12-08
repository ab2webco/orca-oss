/**
 * Invariant: Landing's star button and Settings > Support open Orca Lab's own GitHub repository,
 * and both screens render at phone widths in light and dark themes; Landing fits the column beside
 * both side panels without clipping, its star button takes the click at every width (ORCA-778).
 * Needs E2E: the destination is the URL the renderer hands to main's shell IPC; only a real click
 * reaches that handler, and the screenshots are the rendered evidence the layout needs.
 */

import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { ORCA_REPOSITORY_URL } from '../../src/shared/orca-repository-url'
import { writeSettings } from './helpers/settings-write'

const WIDTHS = [1440, 768, 390, 320] as const
const THEMES = ['light', 'dark'] as const

/** Forces the web fallback, so both screens show the button that opens the repository. */
async function stubGitHubInMain(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const recorder = globalThis as unknown as { __orcaOpenedUrls?: string[] }
    recorder.__orcaOpenedUrls = []
    ipcMain.removeHandler('gh:checkOrcaStarred')
    ipcMain.handle('gh:checkOrcaStarred', () => null)
    ipcMain.removeHandler('shell:openUrl')
    ipcMain.handle('shell:openUrl', (_event, url: string) => {
      recorder.__orcaOpenedUrls?.push(url)
    })
  })
}

async function openedUrls(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(
    () => (globalThis as unknown as { __orcaOpenedUrls?: string[] }).__orcaOpenedUrls ?? []
  )
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

/** The main window floors at 600px, so phone widths need the floor lifted first. */
async function setWindowWidth(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const window_ = BrowserWindow.getAllWindows()[0]
    window_?.setMinimumSize(320, 400)
    window_?.setSize(size, 900)
  }, width)
  await expect.poll(async () => page.evaluate(() => window.innerWidth)).toBe(width)
}

async function clickOpensRepository(app: ElectronApplication, button: Locator): Promise<void> {
  const before = (await openedUrls(app)).length
  await button.click()
  await expect.poll(async () => (await openedUrls(app)).length).toBe(before + 1)
  expect((await openedUrls(app)).at(-1)).toBe(ORCA_REPOSITORY_URL)
}

type LandingLayout = { starTakesClick: boolean; clipped: string[] }

/** Whether a click at the star button's center reaches it, and which Landing text is cut off. */
async function readLandingLayout(page: Page): Promise<LandingLayout> {
  return page.evaluate(() => {
    const landing = document.querySelector<HTMLElement>('[data-landing]')
    if (!landing) {
      return { starTakesClick: false, clipped: ['no [data-landing] root'] }
    }
    const bounds = landing.getBoundingClientRect()
    const star = [...landing.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Open GitHub')
    )
    let starTakesClick = false
    if (star) {
      const box = star.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      starTakesClick = Boolean(hit && star.contains(hit))
    }
    const clipped: string[] = []
    for (const element of landing.querySelectorAll<HTMLElement>('*')) {
      const ownText = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent?.trim() ?? '')
        .join('')
      if (!ownText && element.tagName !== 'BUTTON') {
        continue
      }
      const box = element.getBoundingClientRect()
      const label = `${element.tagName.toLowerCase()} "${(element.textContent ?? '').trim()}"`
      // Why horizontal only: Landing may scroll vertically, but nothing scrolls it sideways.
      if (box.left < bounds.left - 0.5 || box.right > bounds.right + 0.5) {
        clipped.push(
          `${label} sticks out of Landing (${Math.round(box.left)}-${Math.round(box.right)} in ${Math.round(bounds.left)}-${Math.round(bounds.right)})`
        )
      } else if (
        element.scrollWidth > element.clientWidth + 1 &&
        getComputedStyle(element).overflowX !== 'visible'
      ) {
        clipped.push(`${label} is cut off inside its own box`)
      }
    }
    return { starTakesClick, clipped }
  })
}

test('Landing star button opens the fork repository at every width and theme', async ({
  electronApp,
  orcaPage
}, testInfo: TestInfo) => {
  test.setTimeout(300_000)
  await stubGitHubInMain(electronApp)
  await waitForSessionReady(orcaPage)
  // Why: Landing shows the star footer only with no repos or a GitHub-backed one; the seeded repo has neither.
  await orcaPage.evaluate(() =>
    window.__store!.setState({ repos: [], activeRepoId: null, activeWorktreeId: null })
  )

  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    for (const width of WIDTHS) {
      await setWindowWidth(electronApp, orcaPage, width)
      // Why: both panels open is Landing's narrowest column at 768 (about 140px); at phone widths
      // a docked worktree sidebar leaves 40-110px and the right panel overlays, so they are closed there.
      const panelsOpen = width >= 768
      await orcaPage.evaluate((open) => {
        const state = window.__store!.getState()
        state.setSidebarOpen(open)
        state.setRightSidebarOpen(open)
      }, panelsOpen)
      const openGitHub = orcaPage.getByRole('button', { name: 'Open GitHub', exact: true })
      await expect(openGitHub).toBeVisible({ timeout: 15_000 })
      if (panelsOpen) {
        const landingWidth = await orcaPage
          .locator('[data-landing]')
          .evaluate((node) => node.getBoundingClientRect().width)
        expect(landingWidth, `Landing sits beside both panels at ${width}`).toBeLessThan(
          width - 400
        )
      }
      await orcaPage.screenshot({ path: testInfo.outputPath(`landing-${theme}-${width}.png`) })
      const layout = await readLandingLayout(orcaPage)
      expect.soft(layout.starTakesClick, `the star button takes a click at ${width}`).toBe(true)
      expect.soft(layout.clipped, `nothing on Landing is clipped at ${width}`).toEqual([])
      await clickOpensRepository(electronApp, openGitHub)
    }
  }
})

test('Settings > Support opens the fork repository at every width and theme', async ({
  electronApp,
  orcaPage
}, testInfo: TestInfo) => {
  test.setTimeout(300_000)
  await stubGitHubInMain(electronApp)
  await waitForSessionReady(orcaPage)

  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    for (const width of WIDTHS) {
      await setWindowWidth(electronApp, orcaPage, width)
      await orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        state.setSettingsSearchQuery('')
        state.openSettingsTarget({ pane: 'general', repoId: null })
        state.openSettingsPage()
      })
      const openGitHub = orcaPage.getByRole('button', { name: 'Open GitHub', exact: true })
      await expect(openGitHub).toBeVisible({ timeout: 15_000 })
      await openGitHub.scrollIntoViewIfNeeded()
      await orcaPage.screenshot({ path: testInfo.outputPath(`support-${theme}-${width}.png`) })
      await clickOpensRepository(electronApp, openGitHub)
    }
  }
})
