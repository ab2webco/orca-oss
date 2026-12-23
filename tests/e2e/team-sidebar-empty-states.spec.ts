/**
 * ORCA-1652, owner rule: an empty state never offers something already done or not there. With no
 * project the Team view offered Start lead for "this project"; Machines with only this machine
 * said 0 beside "Only this machine". The one list keeps the rule (ORCA-1783).
 */
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

test('with no project the one list offers only Add project, and Machines alone shows no 0', async ({
  orcaPage
}, testInfo) => {
  test.setTimeout(180_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await orcaPage.setViewportSize({ width: 1440, height: 900 })
  const rail = orcaPage.locator('[data-team-sidebar-rail]')
  const team = orcaPage.locator('[data-team-sidebar]')

  // Only this machine: the note and its one action, and no count that says 0 machines.
  await rail.locator('[data-team-rail="machines"]').click()
  const machines = orcaPage.locator('[data-team-machines-page]')
  await expect(machines.locator('[data-team-machines-alone]')).toBeVisible({ timeout: 30_000 })
  await expect(machines.locator('.tabular-nums')).toHaveCount(0)

  const repoIds = await orcaPage.evaluate(() =>
    window.__store!.getState().repos.map((repo) => repo.id)
  )
  for (const repoId of repoIds) {
    await orcaPage.evaluate((id) => window.__store!.getState().removeProject(id), repoId)
  }
  await rail.locator('[data-team-rail="workspaces"]').click()
  const empty = team.locator('[data-team-sidebar-no-project]')
  await expect(empty).toBeVisible({ timeout: 15_000 })
  await expect(team.locator('[data-team-sidebar-no-lead]')).toHaveCount(0)
  await expect(empty.getByRole('button')).toHaveText(['Add project'])
  // The notice already says there are none; the list under it must not say it again (ORCA-1783).
  await expect(team.getByText('No workspaces found')).toHaveCount(0)
  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(orcaPage, { theme })
    await orcaPage.waitForTimeout(500)
    await orcaPage.screenshot({ path: testInfo.outputPath(`no-project-${theme}.png`) })
  }
  await empty.getByRole('button', { name: 'Add project' }).click()
  await expect(orcaPage.getByRole('dialog')).toBeVisible()
})
