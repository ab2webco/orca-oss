/**
 * ORCA-1652: the guided first run, one question per screen with a live preview. Each step's check
 * row is live; a red one offers its fix and Retry, a red required one keeps Next shut, a read that
 * cannot be made says so, and All set appears only once the lead runs.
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

    const step = orcaPage.locator('[data-onboarding-guided]')
    const next = orcaPage.locator('[data-onboarding-next]')
    const goTo = async (id: string, counter: string): Promise<void> => {
      await next.click()
      await expect(step).toHaveAttribute('data-onboarding-step', id)
      await expect(orcaPage.locator('[data-onboarding-counter]')).toHaveText(counter)
    }

    // Step 1 (ORCA-1783): one agent or a team, beside what this machine has, read live.
    const counter = orcaPage.locator('[data-onboarding-counter]')
    await expect(step).toHaveAttribute('data-onboarding-step', 'mode')
    await expect(counter).toHaveText('1 of 5')
    await expect(next, 'Next opened before a choice').toBeDisabled()
    await expectState(orcaPage, 'git', 'ok')
    await expectState(orcaPage, 'agents', 'ok')
    await orcaPage.locator('[data-onboarding-mode="agent"]').click()
    await expect(counter, 'One agent still asks the team steps').toHaveText('1 of 2')
    await expect(next).toBeEnabled()
    await capture(orcaPage, testInfo, 'step-mode-agent')
    await orcaPage.locator('[data-onboarding-mode="team"]').click()
    await expect(counter).toHaveText('1 of 5')
    await expectState(orcaPage, 'claude', 'ok')
    await expect(next).toBeEnabled()
    await capture(orcaPage, testInfo, 'step-mode-team')

    // Step 2: the seeded project, green, with its real top-level files on the right.
    await goTo('project', '2 of 5')
    await expectState(orcaPage, 'project', 'ok')
    await expect(row(orcaPage, 'lead')).toHaveCount(0)
    const tree = orcaPage.locator('[data-onboarding-preview="project"] li')
    await expect(tree.first()).toBeVisible({ timeout: 30_000 })
    await expect(next).toBeEnabled()
    // The answer carries its own check: the project's name is said once, not in a card and a row.
    const question = orcaPage.locator('[data-onboarding-question]')
    const repoName = await orcaPage.evaluate(
      (id) => window.__store!.getState().repos.find((repo) => repo.id === id)?.displayName ?? '',
      repoId
    )
    await expect(question.getByText(repoName, { exact: true })).toHaveCount(1)
    await capture(orcaPage, testInfo, 'step-project')

    // Step 3: the account the lead starts on, with its quota preview.
    await goTo('account', '3 of 5')
    await expect(orcaPage.locator('[data-onboarding-preview="account"]')).toBeVisible()
    await expect(row(orcaPage, 'account')).not.toHaveAttribute(
      'data-onboarding-check-state',
      'fail'
    )
    await expect(question.getByText('System login', { exact: true })).toHaveCount(1)
    await capture(orcaPage, testInfo, 'step-account')

    // Step 4: no tracker is a pass; a signed-out one is red with its fix and Retry, yet optional.
    await goTo('tracker', '4 of 5')
    await expectState(orcaPage, 'tracker', 'ok')
    await capture(orcaPage, testInfo, 'step-tracker')
    await writeSettings(orcaPage, {
      orchestratorGameProjects: { [repoId]: { todo: { provider: 'plane' } } }
    })
    await expectState(orcaPage, 'tracker', 'fail')
    await expect(row(orcaPage, 'tracker')).toContainText('Not connected')
    await expect(row(orcaPage, 'tracker').locator('[data-onboarding-check-fix]')).toHaveText(
      'Connect'
    )
    await expect(row(orcaPage, 'tracker').locator('[data-onboarding-check-retry]')).toBeVisible()
    await expect(next).toBeEnabled()
    await capture(orcaPage, testInfo, 'step-tracker-red')
    // Its fix opens Settings over the run, which comes back on the same step.
    await row(orcaPage, 'tracker').locator('[data-onboarding-check-fix]').click()
    await expect(orcaPage.locator('[data-onboarding-modal]')).toHaveCount(0)
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeView))
      .toBe('settings')
    await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
    await expectGuidedOnboarding(orcaPage)
    await expect(step).toHaveAttribute('data-onboarding-step', 'tracker')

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
    await capture(orcaPage, testInfo, 'step-tracker-unknown')
    await writeSettings(orcaPage, { orchestratorGameProjects: { [repoId]: {} } })

    // Step 5: Next stays shut until the lead runs; the Team preview follows it live.
    await goTo('lead', '5 of 5')
    await expectState(orcaPage, 'lead', 'todo')
    await expect(orcaPage.locator('[data-onboarding-start-lead]')).toBeVisible()
    await expect(next).toBeDisabled()
    await expect(orcaPage.locator('[data-onboarding-preview-lead]')).toHaveAttribute(
      'data-onboarding-preview-lead',
      'todo'
    )
    await capture(orcaPage, testInfo, 'step-lead')
    await startLead(electronApp, orcaPage)
    await expectState(orcaPage, 'lead', 'ok')
    await expect(orcaPage.locator('[data-onboarding-preview-lead]')).toHaveAttribute(
      'data-onboarding-preview-lead',
      'ok'
    )
    await expect(next).toBeEnabled()
    await capture(orcaPage, testInfo, 'step-lead-running')

    // All set keeps the five rows, green, and offers Start working.
    await next.click()
    await expect(orcaPage.locator('[data-onboarding-summary]')).toBeVisible()
    await expect(orcaPage.getByRole('heading', { name: 'All set' })).toBeVisible()
    for (const id of ['mode', 'project', 'account', 'tracker', 'lead']) {
      await expect(row(orcaPage, id)).toBeVisible()
    }
    await expectState(orcaPage, 'lead', 'ok')
    await expectState(orcaPage, 'tracker', 'ok')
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
