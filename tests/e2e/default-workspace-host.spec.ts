/**
 * E2E: Settings > General > Workspace picks the default host for new workspaces (ORCA-1685).
 *
 * Why E2E: the composer's first host comes from useComposerState's initial resolution, the
 * Settings Select and the sidebar host registry together; only the rendered app joins them.
 * The project is seeded on this computer and on an SSH host so the choice is real.
 */

import type { Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'

const SSH_TARGET_ID = 'e2e-default-host-builder'
const SSH_LABEL = 'builder-box'
const SETTING_NAME = 'Default Host for New Workspaces'

/** Adds an SSH copy of the active project, ready on its host, next to the local one. */
async function seedProjectOnSshHost(page: Page): Promise<void> {
  await page.evaluate(
    ({ targetId, label }) => {
      const store = window.__store!
      const state = store.getState()
      const localSetup = state.projectHostSetups.find(
        (setup) => setup.repoId === state.activeRepoId
      )
      const localRepo = state.repos.find((repo) => repo.id === state.activeRepoId)
      if (!localSetup || !localRepo) {
        throw new Error('the active repo has no project host setup to copy')
      }
      const sshRepoId = `${localRepo.id}-on-${targetId}`
      const sshTargetLabels = new Map(state.sshTargetLabels)
      sshTargetLabels.set(targetId, label)
      store.setState({
        sshTargetLabels,
        repos: [
          ...state.repos,
          { ...localRepo, id: sshRepoId, path: '/srv/orca-e2e', connectionId: targetId }
        ],
        projects: state.projects.map((project) =>
          project.id === localSetup.projectId
            ? { ...project, sourceRepoIds: [...project.sourceRepoIds, sshRepoId] }
            : project
        ),
        projectHostSetups: [
          ...state.projectHostSetups,
          {
            ...localSetup,
            id: sshRepoId,
            hostId: `ssh:${targetId}`,
            repoId: sshRepoId,
            path: '/srv/orca-e2e'
          }
        ]
      })
    },
    { targetId: SSH_TARGET_ID, label: SSH_LABEL }
  )
}

async function openComposerRunOn(page: Page): Promise<string> {
  await page.evaluate(() =>
    window.__store!.getState().openModal('new-workspace-composer', { telemetrySource: 'shortcut' })
  )
  const field = page.locator('div[data-run-target-combobox-root="true"]').first()
  await expect(field).toBeVisible()
  return (await field.textContent()) ?? ''
}

async function closeComposer(page: Page): Promise<void> {
  await page.evaluate(() => window.__store!.getState().closeModal())
  await expect(page.locator('div[data-run-target-combobox-root="true"]')).toHaveCount(0)
}

async function capture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const shot = await page.screenshot({ animations: 'disabled', path: testInfo.outputPath(name) })
  await testInfo.attach(name, { body: shot, contentType: 'image/png' })
}

test.describe('Default host for new workspaces', () => {
  test.beforeEach(async ({ orcaPage }) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await seedProjectOnSshHost(orcaPage)
  })

  test.afterEach(async ({ orcaPage }) => {
    await writeSettings(orcaPage, { defaultWorkspaceHostId: null })
  })

  test('the composer opens on the host picked in Settings, and Automatic keeps the active one', async ({
    orcaPage
  }, testInfo) => {
    expect(await openComposerRunOn(orcaPage)).not.toContain(SSH_LABEL)
    await closeComposer(orcaPage)

    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.openSettingsTarget({ pane: 'general', repoId: null })
      state.openSettingsPage()
    })
    const select = orcaPage.getByRole('combobox', { name: SETTING_NAME })
    await select.scrollIntoViewIfNeeded()
    await expect(select).toHaveText('Automatic')
    await select.click()
    await orcaPage.getByRole('option', { name: SSH_LABEL }).click()
    await expect(select).toHaveText(SSH_LABEL)
    await expect
      .poll(() =>
        orcaPage.evaluate(() => window.__store!.getState().settings?.defaultWorkspaceHostId)
      )
      .toBe(`ssh:${SSH_TARGET_ID}`)
    await capture(orcaPage, testInfo, 'default-host-setting.png')
    await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())

    expect(await openComposerRunOn(orcaPage)).toContain(SSH_LABEL)
    await capture(orcaPage, testInfo, 'default-host-composer.png')
    await closeComposer(orcaPage)

    await writeSettings(orcaPage, { defaultWorkspaceHostId: null })
    expect(await openComposerRunOn(orcaPage)).not.toContain(SSH_LABEL)
    await closeComposer(orcaPage)
  })
})
