/**
 * ORCA-1163: the new card style's Card display heads its toggles with Work, Agent and Source,
 * and offers the PR toggle the team row already reads. Captured at every width and theme.
 */
import type { Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

/** Non-scroller elements scrolled sideways: a popup that takes focus can scroll an overflowing app column. */
function scrolledSideways(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((node) => {
        // Why: tab strips and code views scroll sideways by design; only clipped layout must stay put.
        const overflowX = getComputedStyle(node).overflowX
        return node.scrollLeft > 0 && overflowX !== 'auto' && overflowX !== 'scroll'
      })
      .map((node) => `${node.tagName.toLowerCase()}.${String(node.className).slice(0, 80)}`)
  )
}

/**
 * The item's center once its menu's open animation has ended and a frame later it has not moved.
 * Why not two quick reads: a slow renderer holds one frame for a second, so both reads can land
 * mid-animation and the pointer then hits the row above (CI run 43006963175).
 */
async function settledCenter(item: Locator): Promise<{ x: number; y: number }> {
  const box = await item.evaluate(async (node) => {
    const menu = node.closest('[role="menu"]') ?? node
    await Promise.all(menu.getAnimations({ subtree: true }).map((animation) => animation.finished))
    const nextFrame = (): Promise<void> =>
      new Promise((resolve) => requestAnimationFrame(() => resolve()))
    let before = node.getBoundingClientRect()
    for (;;) {
      await nextFrame()
      await nextFrame()
      const after = node.getBoundingClientRect()
      if (after.x === before.x && after.y === before.y) {
        return { x: after.x, y: after.y, width: after.width, height: after.height }
      }
      before = after
    }
  })
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Why: mounting the terminal focuses it at once and again from a fit queued for the next frame,
 * about a second late in the hidden CI window, so a focus() made before that frame is taken back
 * (ORCA-1521). A frame requested after the mount runs after that queued fit.
 */
async function waitForTerminalStartupFocus(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.activeElement?.classList.contains('xterm-helper-textarea') ?? false
      )
    )
    .toBe(true)
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
}

/** 'focused', or what holds focus instead, so a failure names the element that took it. */
function focusHolder(target: Locator): Promise<string> {
  return target.evaluate((node) => {
    const active = document.activeElement
    if (active === node) {
      return 'focused'
    }
    if (!active) {
      return 'nothing'
    }
    const label = active.getAttribute('aria-label')
    return `${active.tagName.toLowerCase()}.${String(active.className).slice(0, 60)}${label ? ` "${label}"` : ''}`
  })
}

test.describe('narrow-width app shell (ORCA-1163)', () => {
  test('the overlaid right panel stays on screen, resizable and closable at 390 and 320', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    for (const width of [390, 320]) {
      await orcaPage.setViewportSize({ width, height: 900 })
      await orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        state.setSidebarOpen(true)
        state.setRightSidebarOpen(true)
      })
      const overlay = orcaPage.locator('[data-right-sidebar-overlay]')
      await expect(overlay).toBeVisible()
      const box = (await overlay.boundingBox())!
      expect(
        box.x + box.width,
        `${width}px: the panel ends at the window edge`
      ).toBeLessThanOrEqual(width + 1)
      const handle = (await overlay.locator('[data-right-sidebar-resize]').boundingBox())!
      expect(handle.x, `${width}px: the resize handle is on screen`).toBeGreaterThanOrEqual(0)
      await orcaPage.mouse.move(handle.x + 1, handle.y + 40)
      await orcaPage.mouse.down()
      await orcaPage.mouse.move(handle.x - 30, handle.y + 40)
      await orcaPage.mouse.up()
      await expect(overlay).toBeVisible()
      await overlay.getByRole('button', { name: 'Toggle right sidebar' }).click()
      await expect
        .poll(() => orcaPage.evaluate(() => window.__store!.getState().rightSidebarOpen))
        .toBe(false)
    }
  })

  // Why: the before/after evidence that wide layouts did not move with the narrow-width fix.
  test('captures the wide shell with both sidebars open', async ({ orcaPage }, testInfo) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    for (const width of [1440, 768]) {
      await orcaPage.setViewportSize({ width, height: 900 })
      await orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        state.setSidebarOpen(true)
        state.setRightSidebarOpen(true)
      })
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        await orcaPage.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`shell-${width}-${theme}.png`)
        })
      }
    }
  })
})

test.describe('Card display groups', () => {
  test('keeps the app in place at narrow widths when the options menu opens', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await waitForTerminalStartupFocus(orcaPage)
    await writeSettings(orcaPage, { experimentalNewWorktreeCardStyle: true })
    for (const width of [390, 320]) {
      await orcaPage.setViewportSize({ width, height: 900 })
      await orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        state.setSidebarOpen(true)
        state.setRightSidebarOpen(true)
      })
      await expect(orcaPage.getByRole('menu')).toHaveCount(0)
      expect(await scrolledSideways(orcaPage), `${width}px before opening`).toEqual([])
      // Why the keyboard: the right drawer covers this button at 390, as a keyboard user can still reach it.
      const trigger = orcaPage.locator('button[aria-label^="Workspace options"]').first()
      await trigger.focus()
      await expect
        .poll(() => focusHolder(trigger), `${width}px: the trigger keeps focus`)
        .toBe('focused')
      await orcaPage.keyboard.press('Enter')
      await orcaPage.getByRole('menuitem', { name: /Card display/ }).focus()
      await orcaPage.keyboard.press('ArrowRight')
      await expect(orcaPage.locator('[data-card-display-group]').first()).toBeVisible()
      expect(await scrolledSideways(orcaPage), `${width}px with the menu open`).toEqual([])
      await orcaPage.keyboard.press('Escape')
      await orcaPage.keyboard.press('Escape')
    }
  })

  // Why: on CI the terminal's first fit runs a frame after startup, about a second late on a
  // hidden window, and its focus closed the menu this spec had just opened (ORCA-1193). A window
  // refocus runs the same terminal focus, so it stands in for that late frame.
  test('a terminal refit while the options menu is open leaves the menu open', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await waitForTerminalStartupFocus(orcaPage)
    await writeSettings(orcaPage, { experimentalNewWorktreeCardStyle: true })
    await orcaPage.setViewportSize({ width: 390, height: 900 })
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.setSidebarOpen(true)
      state.setRightSidebarOpen(true)
    })
    await expect(orcaPage.getByRole('menu')).toHaveCount(0)
    const trigger = orcaPage.locator('button[aria-label^="Workspace options"]').first()
    await trigger.focus()
    await orcaPage.keyboard.press('Enter')
    const cardDisplay = orcaPage.getByRole('menuitem', { name: /Card display/ })
    await cardDisplay.focus()
    await orcaPage.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(cardDisplay).toBeFocused()
    await orcaPage.keyboard.press('ArrowRight')
    await expect(orcaPage.locator('[data-card-display-group]').first()).toBeVisible()
    await orcaPage.keyboard.press('Escape')
    await orcaPage.keyboard.press('Escape')
  })

  test('heads the toggles with Work, Agent and Source and offers the PR toggle', async ({
    orcaPage
  }, testInfo) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await writeSettings(orcaPage, { experimentalNewWorktreeCardStyle: true })

    for (const width of [1440, 768, 390, 320]) {
      await orcaPage.setViewportSize({ width, height: 900 })
      // Why close the right panel: at 390 and 320 it is a drawer over the sidebar (ORCA-1163).
      await orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        state.setSidebarOpen(true)
        state.setRightSidebarOpen(false)
      })
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        // Why wait for zero: a menu still animating out reads as visible for ~100 ms and swallows the click.
        await expect(orcaPage.getByRole('menu')).toHaveCount(0)
        await orcaPage.locator('button[aria-label^="Workspace options"]:visible').first().click()
        // Why the keyboard: at 390 the menu opens below, so a hover crosses Sort by first and
        // Radix's pointer grace keeps that submenu open instead (CI run 42983047371).
        await orcaPage.getByRole('menuitem', { name: /Card display/ }).focus()
        await orcaPage.keyboard.press('ArrowRight')
        const groups = orcaPage.locator('[data-card-display-group]')
        await expect(groups).toHaveText(['Work', 'Agent', 'Source'])
        // At 320 the options menu's left column was cut ('atus', 'branch').
        const mainMenu = orcaPage
          .getByRole('menu')
          .filter({ has: orcaPage.getByRole('menuitem', { name: /Card display/ }) })
        await expect
          .poll(
            async () => {
              const box = await mainMenu.boundingBox()
              return box ? box.x >= 0 && box.x + box.width <= width : false
            },
            { message: `${width}px ${theme}: the options menu leaves the window` }
          )
          .toBe(true)
        // At 320 the submenu was cut at the window's right edge ('Pull request and ch...').
        const submenu = orcaPage.locator('[role="menu"]:has([data-card-display-group])')
        await expect
          .poll(
            async () => {
              const box = await submenu.boundingBox()
              return box ? box.x >= 0 && box.x + box.width <= width : false
            },
            { message: `${width}px ${theme}: the Card display submenu leaves the window` }
          )
          .toBe(true)
        await expect(
          orcaPage.getByRole('menuitemcheckbox', { name: 'Pull request and checks' })
        ).toBeVisible()
        const overflow = await orcaPage.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        )
        expect(overflow, `${width}px ${theme}: the page scrolls sideways`).toBeLessThanOrEqual(0)
        await orcaPage.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`card-display-${width}-${theme}.png`)
        })
        await orcaPage.keyboard.press('Escape')
        await orcaPage.keyboard.press('Escape')
      }
    }
  })

  // Why both paths: at 390 the menu opens below its button, so Sort by sits on the way from the
  // button to Card display (CI run 42983047371). Project order moved to its own header button (ORCA-1216).
  test('opens Card display with the mouse at narrow widths and leaves Sort by shut', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await writeSettings(orcaPage, { experimentalNewWorktreeCardStyle: true })
    const cardDisplay = orcaPage.getByRole('menuitem', { name: /Card display/ })
    const groups = orcaPage.locator('[data-card-display-group]')
    const sortByMenu = orcaPage
      .getByRole('menu')
      .filter({ has: orcaPage.getByRole('menuitemradio', { name: 'Manual' }) })
    for (const width of [390, 320]) {
      await orcaPage.setViewportSize({ width, height: 900 })
      await orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        state.setSidebarOpen(true)
        state.setRightSidebarOpen(false)
      })
      for (const path of ['direct', 'diagonal'] as const) {
        await expect(orcaPage.getByRole('menu')).toHaveCount(0)
        await orcaPage.locator('button[aria-label^="Workspace options"]:visible').first().click()
        const target = await settledCenter(cardDisplay)
        if (path === 'diagonal') {
          const start = await settledCenter(orcaPage.getByRole('menuitem', { name: /Sort by/ }))
          await orcaPage.mouse.move(start.x, start.y)
          await orcaPage.mouse.move(target.x, target.y, { steps: 12 })
        } else {
          await orcaPage.mouse.move(target.x, target.y)
        }
        await expect(groups.first(), `${width}px ${path}: Card display did not open`).toBeVisible()
        await expect(sortByMenu, `${width}px ${path}: Sort by stayed open`).toHaveCount(0)
        await orcaPage.keyboard.press('Escape')
        await orcaPage.keyboard.press('Escape')
      }
    }
  })
})
