/**
 * ORCA-1652: the Workspace board has one home, an icon in the Workspaces header beside Reveal. The
 * left panel has no footer strip left, and the Team view offers no board button of its own.
 */

import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { setTheme } from './helpers/settings-window'

const sidebar = '[data-worktree-sidebar-root]'
const board = `${sidebar} [data-workspace-board-trigger]`

test('the Workspace board opens from the Workspaces header at every panel width, and from nowhere else', async ({
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await orcaPage.setViewportSize({ width: 1440, height: 900 })

  await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="workspaces"]').click()
  await expect(orcaPage.locator(board)).toHaveCount(0)

  await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="workspaces"]').click()
  const title = orcaPage.locator(`${sidebar} [data-sidebar-section-title]`)
  await expect(title).toBeVisible()
  const header = orcaPage.locator(`${sidebar} [data-sidebar-list-header]`)
  await expect(header.locator('[data-workspace-board-trigger]')).toHaveCount(1)
  await expect(header.getByRole('button', { name: 'Reveal active workspace' })).toHaveCount(1)
  await expect(orcaPage.locator(board)).toHaveCount(1)

  for (const [label, width] of [
    ['min', 220],
    ['default', 280],
    ['max', 500]
  ] as const) {
    await orcaPage.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      // Whole inside the panel, and no header control drawn over the list's title.
      const inside = await orcaPage.evaluate((selector) => {
        const panel = document.querySelector(selector)!.getBoundingClientRect()
        const name = document
          .querySelector(`${selector} [data-sidebar-section-title]`)!
          .getBoundingClientRect()
        const header = document
          .querySelector(`${selector} [data-sidebar-section-title]`)!
          .closest('[data-sidebar-list-header]')!
        const buttons = [...header.querySelectorAll('button')].map((b) => b.getBoundingClientRect())
        return {
          fits: buttons.every((b) => b.left >= panel.left && b.right <= panel.right),
          clearOfTitle: buttons.every(
            (b) =>
              b.right <= name.left ||
              b.left >= name.right ||
              b.bottom <= name.top ||
              b.top >= name.bottom
          )
        }
      }, sidebar)
      expect(inside, `${label} ${theme}`).toEqual({ fits: true, clearOfTitle: true })
      await orcaPage.locator(sidebar).screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`workspaces-header-${label}-${theme}.png`)
      })
    }
  }

  await orcaPage.locator(board).click()
  const sheet = orcaPage.locator('[data-workspace-board-sheet]')
  await expect(sheet).toBeVisible()
  await expect(orcaPage.locator(board)).toHaveAttribute('aria-pressed', 'true')
  await orcaPage.locator(board).click()
  await expect(sheet).toHaveCount(0)
})
