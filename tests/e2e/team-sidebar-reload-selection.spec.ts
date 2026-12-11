/**
 * ORCA-1652: after a reload the left panel shows the open project's lead as the selected row, so
 * the right sidebar must open that lead's Home as a click does, not Files until a second click.
 */
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { waitForSessionReady } from './helpers/store'
import { startLead } from './helpers/team-sidebar-lead'
import { openLeadHome } from './helpers/agent-home'

test('a reload opens the selected lead in the right sidebar without a click', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await startLead(electronApp, orcaPage)
  await openLeadHome(orcaPage)

  // Saved UI as the owner had it: the right sidebar was last on Files.
  await orcaPage.evaluate(async () => {
    await window.api.ui.set({ rightSidebarOpen: true, rightSidebarTab: 'explorer' })
  })
  await orcaPage.reload({ waitUntil: 'domcontentloaded' })
  await waitForSessionReady(orcaPage)

  const home = orcaPage.locator('[data-agent-home]')
  await expect(
    home,
    "the reloaded window opens the lead's Home on its own, as a click on its row does"
  ).toHaveAttribute('data-agent-home-role', 'lead', { timeout: 30_000 })
  await expect
    .poll(() => orcaPage.evaluate(() => window.__store!.getState().rightSidebarTab))
    .toBe('agent')
  await orcaPage.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('reloaded-lead-home.png')
  })
})
