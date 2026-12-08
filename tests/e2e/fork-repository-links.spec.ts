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

const WIDTHS = [1440, 768, 600, 390, 320] as const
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

/**
 * Whether a click at the star button's center reaches it, and which Landing text is cut off: each
 * text run is measured against the viewport and every ancestor that clips overflow, not only Landing.
 */
async function readLandingLayout(page: Page): Promise<LandingLayout> {
  return page.evaluate(() => {
    const landing = document.querySelector<HTMLElement>('[data-landing]')
    if (!landing) {
      return { starTakesClick: false, clipped: ['no [data-landing] root'] }
    }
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
    if (landing.scrollWidth > landing.clientWidth + 1) {
      clipped.push(`Landing scrolls sideways (${landing.scrollWidth} in ${landing.clientWidth})`)
    }
    const walker = document.createTreeWalker(landing, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? ''
      const owner = node.parentElement
      if (!text || !owner || owner.getClientRects().length === 0) {
        continue
      }
      const range = document.createRange()
      range.selectNodeContents(node)
      const box = range.getBoundingClientRect()
      let clip = {
        left: 0,
        right: window.innerWidth,
        top: -Infinity,
        bottom: Infinity
      }
      let clipper = 'the window'
      for (let element: HTMLElement | null = owner; element; element = element.parentElement) {
        const style = getComputedStyle(element)
        if (style.overflowX === 'visible' && style.overflowY === 'visible') {
          continue
        }
        const rect = element.getBoundingClientRect()
        const left = rect.left + element.clientLeft
        const top = rect.top + element.clientTop
        // Why Landing's own height is skipped: it scrolls vertically, so text below the fold is reachable.
        const clipsVertically = element !== landing && landing.contains(element)
        const next = {
          left: Math.max(clip.left, left),
          right: Math.min(clip.right, left + element.clientWidth),
          top: clipsVertically ? Math.max(clip.top, top) : clip.top,
          bottom: clipsVertically ? Math.min(clip.bottom, top + element.clientHeight) : clip.bottom
        }
        if (next.left !== clip.left || next.right !== clip.right) {
          clipper = element === landing ? 'Landing' : `<${element.tagName.toLowerCase()}>`
        }
        clip = next
      }
      if (
        box.left < clip.left - 0.5 ||
        box.right > clip.right + 0.5 ||
        box.top < clip.top - 0.5 ||
        box.bottom > clip.bottom + 0.5
      ) {
        clipped.push(
          `"${text}" is cut off by ${clipper} (${Math.round(box.left)}-${Math.round(box.right)} in ${Math.round(clip.left)}-${Math.round(clip.right)})`
        )
      }
    }
    return { starTakesClick, clipped }
  })
}

type LandingPanels = 'none' | 'left' | 'both'

/**
 * The window's default width (the display's work area) with no panels, 1440 and 768 beside both
 * panels (768 is the narrowest column, about 140px), and 600, the main window's minimum width,
 * beside the worktree sidebar: both panels there make the right one overlay Landing by design
 * (ORCA-1256). 390 and 320 only reach Landing in Orca Web on a phone browser, where the sidebar
 * must be closed: docked, it leaves Landing 40-110px.
 */
function landingCases(defaultWidth: number): { width: number; panels: LandingPanels }[] {
  return [
    { width: defaultWidth, panels: 'none' },
    { width: 1440, panels: 'both' },
    { width: 768, panels: 'both' },
    { width: 600, panels: 'left' },
    { width: 390, panels: 'none' },
    { width: 320, panels: 'none' }
  ]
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
    window.__store!.setState({
      repos: [],
      activeRepoId: null,
      activeWorktreeId: null
    })
  )

  const defaultWidth = await orcaPage.evaluate(() => window.innerWidth)
  const cases = landingCases(defaultWidth)

  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    for (const { width, panels } of cases) {
      await setWindowWidth(electronApp, orcaPage, width)
      await orcaPage.evaluate((open) => {
        const state = window.__store!.getState()
        state.setSidebarOpen(open !== 'none')
        state.setRightSidebarOpen(open === 'both')
      }, panels)
      const name = `${width}-${panels === 'none' ? 'no-panels' : panels === 'left' ? 'sidebar' : 'both-panels'}`
      const openGitHub = orcaPage.getByRole('button', {
        name: 'Open GitHub',
        exact: true
      })
      await expect(openGitHub).toBeVisible({ timeout: 15_000 })
      if (panels === 'both') {
        const landingWidth = await orcaPage
          .locator('[data-landing]')
          .evaluate((node) => node.getBoundingClientRect().width)
        expect(landingWidth, `Landing sits beside both panels at ${width}`).toBeLessThan(
          width - 400
        )
      }
      await orcaPage.screenshot({
        path: testInfo.outputPath(`landing-${theme}-${name}.png`)
      })
      const layout = await readLandingLayout(orcaPage)
      expect.soft(layout.starTakesClick, `the star button takes a click at ${name}`).toBe(true)
      expect.soft(layout.clipped, `nothing on Landing is clipped at ${name}`).toEqual([])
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
      const openGitHub = orcaPage.getByRole('button', {
        name: 'Open GitHub',
        exact: true
      })
      await expect(openGitHub).toBeVisible({ timeout: 15_000 })
      await openGitHub.scrollIntoViewIfNeeded()
      await orcaPage.screenshot({
        path: testInfo.outputPath(`support-${theme}-${width}.png`)
      })
      await clickOpensRepository(electronApp, openGitHub)
    }
  }
})
