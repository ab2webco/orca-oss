/**
 * ORCA-1730 PR 2: upstream 1.4.309's "Run each Codex terminal on its own server" and its shared-server
 * warning. The switch is proven in a real shell: a new terminal reads ORCA_CODEX_ISOLATE, the variable
 * the codex wrapper checks before adding --no-daemon. The banner is driven by stubbing the one main
 * answer that needs a live Codex server (unit tests cover that probe), then captured with its dialog.
 */
import type { Page } from '@stablyai/playwright-test'
import type { GlobalSettings } from '../../src/shared/global-settings-types'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { execInTerminal, waitForActivePanePtyId, waitForTerminalOutput } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { THEMES, setTheme } from './helpers/settings-window'

const ISOLATION = 'Run each Codex terminal on its own server'
const WARNING = 'Warn when a Codex tab shares a server'
const BANNER = 'This Codex is sharing a server with your other Codex tabs'

async function mainSettings(page: Page): Promise<GlobalSettings> {
  return page.evaluate(() => window.api.settings.get())
}

/** Opens a new terminal tab and returns its pty id once the shell is bound. */
async function openTerminalTab(page: Page, previousPtyId: string | null): Promise<string> {
  await page.evaluate(() => {
    const state = window.__store!.getState()
    state.createTab(state.activeWorktreeId!, undefined, undefined, { activate: true })
  })
  await expect
    .poll(async () => {
      const ptyId = await waitForActivePanePtyId(page)
      return ptyId !== previousPtyId
    })
    .toBe(true)
  return waitForActivePanePtyId(page)
}

async function readIsolateVar(page: Page, ptyId: string, marker: string): Promise<void> {
  await execInTerminal(page, ptyId, `echo "${marker}=[\${ORCA_CODEX_ISOLATE-unset}]"`)
}

test('a new terminal follows the Codex own-server switch', async ({ orcaPage }) => {
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { codexTerminalServerIsolation: true })
  await ensureTerminalVisible(orcaPage)

  const isolated = await openTerminalTab(orcaPage, null)
  await readIsolateVar(orcaPage, isolated, 'on')
  // Unset keeps the wrapper's default, which adds --no-daemon.
  await waitForTerminalOutput(orcaPage, 'on=[unset]', 20_000)

  await writeSettings(orcaPage, { codexTerminalServerIsolation: false })
  const shared = await openTerminalTab(orcaPage, isolated)
  await readIsolateVar(orcaPage, shared, 'off')
  await waitForTerminalOutput(orcaPage, 'off=[0]', 20_000)
})

test('Settings and the pane banner: Codex own server and the shared-server warning', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, {
    codexTerminalServerIsolation: true,
    codexSharedServerWarning: true
  })

  // Settings: both switches save, and the warning hides while sharing is the chosen mode.
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  const isolation = orcaPage.getByRole('switch', { name: ISOLATION })
  const warning = orcaPage.getByRole('switch', { name: WARNING })
  await expect(isolation).toBeVisible({ timeout: 15_000 })
  await expect(isolation).toHaveAttribute('aria-checked', 'true')
  await expect(warning).toHaveAttribute('aria-checked', 'true')
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    await isolation.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await orcaPage.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`codex-server-settings-${theme}.png`)
    })
  }
  await isolation.click()
  await expect
    .poll(async () => (await mainSettings(orcaPage)).codexTerminalServerIsolation)
    .toBe(false)
  await expect(warning).toHaveCount(0)
  await isolation.click()
  await expect(warning).toBeVisible()
  await warning.click()
  await expect.poll(async () => (await mainSettings(orcaPage)).codexSharedServerWarning).toBe(false)
  await warning.click()
  await expect.poll(async () => (await mainSettings(orcaPage)).codexSharedServerWarning).toBe(true)

  // Banner: main says this pane's Codex joined the shared server; the fix runs against this pane.
  const fixCalls = await electronApp.evaluate(({ ipcMain }) => {
    const calls: string[] = []
    ;(globalThis as { __codexFixCalls?: string[] }).__codexFixCalls = calls
    ipcMain.removeHandler('pty:isCodexOnSharedServer')
    ipcMain.handle('pty:isCodexOnSharedServer', () => ({
      joined: true,
      openedBeforeWrapper: false
    }))
    ipcMain.removeHandler('pty:disableCodexSharedServerAutoStart')
    ipcMain.handle('pty:disableCodexSharedServerAutoStart', (_event, args: { id: string }) => {
      calls.push(args.id)
      return true
    })
    return calls.length
  })
  expect(fixCalls).toBe(0)
  await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
  await ensureTerminalVisible(orcaPage)
  const ptyId = await waitForActivePanePtyId(orcaPage)
  // Why seeded: the foreground read sees a real `codex` only when one runs; the E2E host has none.
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    const tabId = state.activeTabId!
    const leafId = window.__paneManagers!.get(tabId)!.getActivePane()!.leafId
    window.__store!.setState({
      paneForegroundAgentByPaneKey: {
        ...state.paneForegroundAgentByPaneKey,
        [`${tabId}:${leafId}`]: { agent: 'codex', shellForeground: false }
      }
    } as never)
  })
  const banner = orcaPage.getByText(BANNER)
  await expect(banner).toBeVisible({ timeout: 20_000 })
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    await orcaPage.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`codex-server-banner-${theme}.png`)
    })
  }

  await orcaPage.getByRole('button', { name: 'Fix', exact: true }).click()
  const dialog = orcaPage.getByRole('dialog', { name: 'Give each Codex tab its own server?' })
  await expect(dialog).toBeVisible()
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    await orcaPage.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`codex-server-fix-dialog-${theme}.png`)
    })
  }
  await dialog.getByRole('button', { name: 'Turn off sharing' }).click()
  await expect(dialog).toHaveCount(0)
  const calls = await electronApp.evaluate(
    () => (globalThis as { __codexFixCalls?: string[] }).__codexFixCalls ?? []
  )
  expect(calls).toEqual([ptyId])
})
