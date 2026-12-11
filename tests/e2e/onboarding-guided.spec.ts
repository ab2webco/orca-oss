/**
 * ORCA-1652: the guided first run. Each requirement is a live check row; a red one offers its fix
 * and Retry, a read that cannot be made says so, and All set appears only once the lead runs.
 * Reopened from the gear with the lead running, it reads green with no second Start lead.
 */
import type { Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { startLead } from './helpers/team-sidebar-lead'
import { expectGuidedOnboarding } from './helpers/onboarding-guided'

const WINDOWS = [
  { name: 'default', width: 1440, height: 900 },
  { name: 'small', width: 1024, height: 700 }
] as const

const row = (page: Page, id: string) => page.locator(`[data-onboarding-check="${id}"]`)

async function expectState(page: Page, id: string, state: string): Promise<void> {
  await expect(row(page, id), `${id} row`).toHaveAttribute('data-onboarding-check-state', state, {
    timeout: 30_000
  })
}

async function capture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  for (const language of ['en', 'es'] as const) {
    await writeSettings(page, { uiLanguage: language })
    for (const theme of ['light', 'dark'] as const) {
      await writeSettings(page, { theme })
      for (const size of WINDOWS) {
        await page.setViewportSize({ width: size.width, height: size.height })
        await page.mouse.move(0, 0)
        await page.waitForTimeout(150)
        await page.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`${name}-${language}-${theme}-${size.name}.png`)
        })
      }
    }
  }
  await writeSettings(page, { uiLanguage: 'en', theme: 'dark' })
}

test.describe('Guided first run', () => {
  test.use({ dismissOnboarding: false })

  test('checks each requirement live, offers fixes on red, and reads All set once the lead runs', async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    test.setTimeout(600_000)
    await waitForSessionReady(orcaPage)
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    await expectGuidedOnboarding(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    const repoId = await orcaPage.evaluate(
      (id) => window.__store!.getState().getKnownWorktreeById(id)?.repoId ?? '',
      worktreeId
    )

    // A seeded project with a workspace open, no tracker and no lead yet.
    await expectState(orcaPage, 'project', 'ok')
    await expectState(orcaPage, 'tracker', 'ok')
    await expectState(orcaPage, 'lead', 'todo')
    await expect(row(orcaPage, 'lead').locator('[data-team-start-lead]')).toBeVisible()
    await expect(orcaPage.locator('[data-onboarding-done]')).toBeDisabled()
    await expect(orcaPage.locator('[data-onboarding-summary]')).toHaveCount(0)
    await capture(orcaPage, testInfo, 'guided-start')

    // A tracker this machine is not signed in to reads red, with its fix and Retry.
    await writeSettings(orcaPage, {
      orchestratorGameProjects: { [repoId]: { todo: { provider: 'plane' } } }
    })
    await expectState(orcaPage, 'tracker', 'fail')
    await expect(row(orcaPage, 'tracker')).toContainText('Not connected')
    await expect(row(orcaPage, 'tracker').locator('[data-onboarding-check-fix]')).toHaveText(
      'Connect'
    )
    await expect(row(orcaPage, 'tracker').locator('[data-onboarding-check-retry]')).toBeVisible()
    await capture(orcaPage, testInfo, 'guided-tracker-red')
    // Its fix opens Settings over the run, which waits behind it and comes back.
    await row(orcaPage, 'tracker').locator('[data-onboarding-check-fix]').click()
    await expect(orcaPage.locator('[data-onboarding-modal]')).toHaveCount(0)
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeView))
      .toBe('settings')
    await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
    await expectGuidedOnboarding(orcaPage)

    // A tool whose status this machine never reported is a read it could not make: never green.
    await writeSettings(orcaPage, {
      orchestratorGameProjects: { [repoId]: { todo: { provider: 'gitlab' } } }
    })
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      const status = state.preflightStatus ?? {
        git: { installed: true },
        gh: { installed: false, authenticated: false }
      }
      window.__store!.setState({
        preflightStatus: { ...status, glab: undefined },
        preflightStatusChecked: true
      })
    })
    await expectState(orcaPage, 'tracker', 'unknown')
    await expect(row(orcaPage, 'tracker')).toContainText("Couldn't check")
    await expect(row(orcaPage, 'tracker').locator('[data-onboarding-check-fix]')).toHaveCount(0)
    await capture(orcaPage, testInfo, 'guided-tracker-unknown')

    // With no tracker and a live lead, every row is green and All set offers Start working.
    await writeSettings(orcaPage, { orchestratorGameProjects: { [repoId]: {} } })
    await startLead(electronApp, orcaPage)
    await expectState(orcaPage, 'lead', 'ok')
    await expectState(orcaPage, 'tracker', 'ok')
    await expect(orcaPage.locator('[data-onboarding-summary]')).toBeVisible({ timeout: 30_000 })
    await expect(orcaPage.getByRole('heading', { name: 'All set' })).toBeVisible()
    await expect(orcaPage.locator('[data-onboarding-done]')).toBeEnabled()
    await capture(orcaPage, testInfo, 'guided-all-set')

    // Customize holds the optional extras, each the editor Settings shows.
    await orcaPage.locator('[data-onboarding-customize]').click()
    for (const id of ['scene', 'view', 'model', 'machines', 'more']) {
      await expect(orcaPage.locator(`[data-onboarding-extra="${id}"]`)).toBeVisible()
    }
    await capture(orcaPage, testInfo, 'guided-customize')

    // The lead's model is the project override Settings edits, so it is saved for the next start.
    const model = orcaPage.locator('[data-onboarding-extra="model"] input')
    await model.scrollIntoViewIfNeeded()
    await model.fill('opus')
    await model.blur()
    await expect
      .poll(() =>
        orcaPage.evaluate(async () => {
          const projects = (await window.api.settings.get()).orchestratorGameProjects ?? {}
          return Object.values(projects).map((layer) => layer.orchestrator?.model ?? null)
        })
      )
      .toEqual(['opus'])
    await capture(orcaPage, testInfo, 'guided-customize-model')
    await orcaPage.locator('[data-onboarding-extras-back]').click()
    await expectGuidedOnboarding(orcaPage)

    await orcaPage.locator('[data-onboarding-done]').click()
    await expect(orcaPage.locator('[data-onboarding-modal]')).toHaveCount(0)
    await expect
      .poll(() => orcaPage.evaluate(async () => (await window.api.onboarding.get()).outcome))
      .toBe('completed')

    // Reopened from the gear with the lead running: green rows and no second Start lead.
    await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="settings"]').click()
    await orcaPage.getByRole('menuitem', { name: 'Onboarding' }).click()
    await expectGuidedOnboarding(orcaPage)
    await expectState(orcaPage, 'lead', 'ok')
    await expect(orcaPage.locator('[data-onboarding-guided] [data-team-start-lead]')).toHaveCount(0)
    await expect(orcaPage.locator('[data-onboarding-summary]')).toBeVisible()
    await capture(orcaPage, testInfo, 'guided-reopened')
  })
})
