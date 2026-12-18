import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { showTeamView } from './helpers/agent-home'

// Why made-up accounts: captures must never show a real login (ORCA-717).
type Account = { id: string; email: string; session: number; weekly: number }
const ONE: Account[] = [{ id: 'e2e-one', email: 'one@example.test', session: 12, weekly: 30 }]
const THREE: Account[] = [
  { id: 'e2e-busy', email: 'busy@example.test', session: 71, weekly: 64 },
  { id: 'e2e-free', email: 'free@example.test', session: 8, weekly: 22 },
  { id: 'e2e-mid', email: 'mid@example.test', session: 40, weekly: 51 }
]
const MEMORY_KEY = 'orca.teamLead.accountByRepo'

/** Main answers the account list with `accounts`; the renderer reads their 5h and 7d use from its slice. */
async function seedAccounts(
  electronApp: ElectronApplication,
  page: Page,
  accounts: Account[]
): Promise<void> {
  const list = {
    activeAccountId: accounts[0].id,
    accounts: accounts.map(({ id, email }) => ({
      id,
      email,
      authMethod: 'subscription-oauth',
      createdAt: 1,
      updatedAt: 1,
      lastAuthenticatedAt: 1
    }))
  }
  await electronApp.evaluate(({ ipcMain }, fixture) => {
    ipcMain.removeHandler('claudeAccounts:list')
    ipcMain.handle('claudeAccounts:list', async () => fixture)
  }, list)
  await page.evaluate((rows) => {
    const store = window.__store!
    const window5h = (usedPercent: number, windowMinutes: number) => ({
      usedPercent,
      windowMinutes,
      resetsAt: null,
      resetDescription: null
    })
    const now = Date.now()
    const settings = store.getState().settings!
    store.setState({
      // Why settings too: adding an account in Settings changes them, which makes Start read again.
      settings: {
        ...settings,
        claudeManagedAccounts: rows.map((row) => ({ ...row, label: row.email })),
        activeClaudeManagedAccountId: rows[0].id
      },
      rateLimits: {
        ...store.getState().rateLimits,
        inactiveClaudeAccounts: rows.map((row) => ({
          accountId: row.id,
          updatedAt: now,
          isFetching: false,
          rateLimits: {
            provider: 'claude',
            session: window5h(row.session, 300),
            weekly: window5h(row.weekly, 10080),
            updatedAt: now,
            error: null,
            status: 'ok'
          }
        }))
      }
    } as never)
  }, accounts)
}

/** Start stays mounted atop the one list; the seeded accounts alone must make it read them again. */
async function redrawTeamView(page: Page) {
  const left = await showTeamView(page)
  const block = left.locator('[data-team-sidebar-no-lead]')
  await expect(block).toBeVisible()
  return block
}

test('Start lead starts on the only account and names it, and with three opens a picker on the most free one', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await orcaPage.evaluate((key) => window.localStorage.removeItem(key), MEMORY_KEY)
  const shot = async (name: string) => {
    for (const theme of ['dark', 'light'] as const) {
      await writeSettings(orcaPage, { theme })
      await orcaPage.waitForTimeout(250)
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`${name}-${theme}.png`)
      })
    }
  }

  await seedAccounts(electronApp, orcaPage, ONE)
  let block = await redrawTeamView(orcaPage)
  const direct = block.locator('[data-team-start-lead="direct"]')
  await expect(direct).toBeEnabled()
  await expect(block.locator('[data-team-start-lead-on]')).toHaveText('one@example.test')
  await expect(block.locator('[data-team-start-lead="pick"]')).toHaveCount(0)
  await shot('start-lead-one-account')

  await seedAccounts(electronApp, orcaPage, THREE)
  block = await redrawTeamView(orcaPage)
  const pick = block.locator('[data-team-start-lead="pick"]')
  await expect(pick).toBeVisible()
  await expect(block.locator('[data-team-start-lead-on]')).toHaveCount(0)
  await pick.click()
  const rows = orcaPage.locator('[data-team-start-lead-account]')
  await expect(rows).toHaveCount(3)
  // The native pick (most quota) comes first, preselected, with each account's 5h and 7d use.
  await expect(rows.first()).toHaveAttribute('data-team-start-lead-account', 'e2e-free')
  await expect(rows.first()).toHaveAttribute('data-preselected', 'true')
  await expect(rows.first()).toContainText('5h 8% · 7d 22%')
  await expect(rows.filter({ hasText: 'busy@example.test' })).toContainText('5h 71% · 7d 64%')
  await expect(rows.first()).toBeFocused()
  await shot('start-lead-three-accounts')

  const tabsBefore = await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    return Object.values(state.tabsByWorktree).flat().length
  })
  await orcaPage.keyboard.press('Enter')
  await expect(rows).toHaveCount(0)
  await expect
    .poll(() =>
      orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        return Object.values(state.tabsByWorktree).flat().length
      })
    )
    .toBeGreaterThan(tabsBefore)
  const remembered = await orcaPage.evaluate(
    (key) => Object.values(JSON.parse(window.localStorage.getItem(key) ?? '{}')),
    MEMORY_KEY
  )
  expect(remembered, 'the project keeps the account its lead started on').toEqual(['e2e-free'])
})
