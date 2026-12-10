import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { expect, test } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { ORCA_REPOSITORY_URL } from '../../src/shared/orca-repository-url'
import { ORCA_CHANGELOG_URL, ORCA_DOCS_INDEX_URL } from '../../src/shared/orca-docs-urls'

// Why: the left sidebar clamps between 220 and 500 px and opens at 280, and the menu sits at its foot.
const SIDEBAR_WIDTHS = [220, 280, 500] as const
const THEMES = ['light', 'dark'] as const
const COPY = {
  en: { help: 'Settings', feedback: 'Send Feedback', docs: 'Docs', submit: 'Continue on GitHub' },
  es: {
    help: 'Ajustes',
    feedback: 'Enviar comentarios',
    docs: 'Documentación',
    submit: 'Continuar en GitHub'
  }
} as const

type OpenedUrlsGlobal = { __orcaOpenedUrls?: string[] }

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

async function setSidebarWidth(page: Page, width: number): Promise<void> {
  await page.evaluate((next) => window.__store!.getState().setSidebarWidth(next), width)
  await expect
    .poll(() =>
      page.evaluate(() =>
        Math.round(
          document.querySelector('[data-worktree-sidebar-root]')?.getBoundingClientRect().width ?? 0
        )
      )
    )
    .toBe(width)
}

async function waitForSurfaceToSettle(surface: Locator): Promise<void> {
  await expect
    .poll(() =>
      surface.evaluate((element) =>
        element.getAnimations().every((animation) => animation.playState !== 'running')
      )
    )
    .toBe(true)
}

async function recordOpenedUrls(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const opened: string[] = []
    ;(globalThis as OpenedUrlsGlobal).__orcaOpenedUrls = opened
    ipcMain.removeHandler('shell:openUrl')
    ipcMain.handle('shell:openUrl', (_event, url: string) => {
      opened.push(url)
    })
  })
}

async function readOpenedUrls(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => (globalThis as OpenedUrlsGlobal).__orcaOpenedUrls ?? [])
}

test.describe('The gear menu links only to this project', () => {
  test.beforeEach(async ({ orcaPage }) => {
    await waitForSessionReady(orcaPage)
  })

  test('every external Help item opens a destination this project owns', async ({
    electronApp,
    orcaPage
  }) => {
    await recordOpenedUrls(electronApp)
    for (const label of ['Docs', 'Changelog', 'GitHub']) {
      await orcaPage.getByRole('button', { name: 'Settings', exact: true }).click()
      await orcaPage.getByRole('menuitem', { name: label, exact: true }).click()
      await expect(orcaPage.getByRole('menu')).toHaveCount(0)
    }
    await expect
      .poll(() => readOpenedUrls(electronApp))
      .toEqual([ORCA_DOCS_INDEX_URL, ORCA_CHANGELOG_URL, ORCA_REPOSITORY_URL])
  })

  // Why one test per language: at ~1 frame/s on Linux CI both languages overran one 120 s budget.
  for (const language of ['en', 'es'] as const) {
    test(`captures the Help menu and feedback dialog at every sidebar width and theme in ${language}`, async ({
      orcaPage
    }, testInfo: TestInfo) => {
      await writeSettings(orcaPage, { uiLanguage: language })
      const copy = COPY[language]
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        for (const width of SIDEBAR_WIDTHS) {
          await setSidebarWidth(orcaPage, width)
          await orcaPage.getByRole('button', { name: copy.help, exact: true }).click()
          const menu = orcaPage.getByRole('menu')
          await expect(menu.getByRole('menuitem', { name: copy.docs, exact: true })).toBeVisible()
          await expect(menu.getByRole('menuitem', { name: /Discord|^X$/ })).toHaveCount(0)
          await waitForSurfaceToSettle(menu)
          await orcaPage.screenshot({
            path: testInfo.outputPath(`help-menu-${language}-${theme}-${width}.png`)
          })
          await orcaPage.keyboard.press('Escape')
          await expect(menu).toHaveCount(0)
        }

        // Why once per theme: the dialog ignores sidebar width, and each open costs ~20 s on Linux CI.
        await orcaPage.getByRole('button', { name: copy.help, exact: true }).click()
        await orcaPage.getByRole('menuitem', { name: copy.feedback, exact: true }).click()
        const dialog = orcaPage.getByRole('dialog')
        await expect(dialog).toBeVisible()
        await expect(dialog.getByRole('button', { name: /Discord|X$/ })).toHaveCount(0)
        // ORCA-1510: es once showed this button in English.
        await expect(dialog.getByRole('button', { name: copy.submit, exact: true })).toBeVisible()
        await waitForSurfaceToSettle(dialog)
        // Why a clip: the full window shows the real user@host; dialog.screenshot waits ~3 s on CI.
        const box = await dialog.boundingBox()
        expect(box).not.toBeNull()
        await orcaPage.screenshot({
          path: testInfo.outputPath(`feedback-dialog-${language}-${theme}.png`),
          clip: box!
        })
        await orcaPage.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
      }
    })
  }
})
