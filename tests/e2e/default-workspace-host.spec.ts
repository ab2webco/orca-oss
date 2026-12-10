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

/**
 * Puts the active repo and an SSH copy of it in one project, ready on both hosts.
 * Why built here: the seeded profile's catalog may hold no setup for the active repo yet.
 */
async function seedProjectOnSshHost(page: Page): Promise<void> {
  await page.evaluate(
    ({ targetId, label }) => {
      const store = window.__store!
      const state = store.getState()
      const activeRepoId = Object.entries(state.worktreesByRepo).find(([, worktrees]) =>
        worktrees.some((worktree) => worktree.id === state.activeWorktreeId)
      )?.[0]
      const localRepo = state.repos.find((repo) => repo.id === activeRepoId)
      if (!localRepo) {
        throw new Error('the active worktree has no repo')
      }
      const projectId = 'e2e-default-host-project'
      const sshRepoId = `${localRepo.id}-on-${targetId}`
      const setupFor = (repoId: string, hostId: 'local' | `ssh:${string}`, path: string) => ({
        id: repoId,
        projectId,
        hostId,
        repoId,
        path,
        displayName: localRepo.displayName,
        setupState: 'ready' as const,
        setupMethod: 'legacy-repo' as const,
        createdAt: 1,
        updatedAt: 1
      })
      const sshTargetLabels = new Map(state.sshTargetLabels)
      sshTargetLabels.set(targetId, label)
      store.setState({
        activeRepoId: localRepo.id,
        sshTargetLabels,
        repos: [
          ...state.repos,
          { ...localRepo, id: sshRepoId, path: '/srv/orca-e2e', connectionId: targetId }
        ],
        projects: [
          ...state.projects.filter((project) => !project.sourceRepoIds.includes(localRepo.id)),
          {
            id: projectId,
            displayName: localRepo.displayName,
            badgeColor: localRepo.badgeColor,
            sourceRepoIds: [localRepo.id, sshRepoId],
            createdAt: 1,
            updatedAt: 1
          }
        ],
        projectHostSetups: [
          ...state.projectHostSetups.filter((setup) => setup.repoId !== localRepo.id),
          setupFor(localRepo.id, 'local', localRepo.path),
          setupFor(sshRepoId, `ssh:${targetId}`, '/srv/orca-e2e')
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
