import type { Locator, Page } from '@stablyai/playwright-test'
import { expect } from '@stablyai/playwright-test'
import { evaluateThroughContextSwaps } from './isolated-diff-repo-activation'
import { createShowcaseRepo } from './showcase-repo'

/**
 * Adds 'lumen-app', a real project with no lead, without activating it. Why: a project with a lead
 * opens its team (ORCA-1757), so a project's own selection needs one without a lead.
 */
export async function addProjectWithoutLead(page: Page): Promise<string> {
  const repoPath = createShowcaseRepo()
  const repoId = await evaluateThroughContextSwaps(
    page,
    () =>
      page.evaluate(
        async (path) => (await window.__store!.getState().addRepoPath(path))?.id ?? null,
        repoPath
      ),
    'adding a project without a lead'
  )
  if (!repoId) {
    throw new Error(`the project without a lead was not added: ${repoPath}`)
  }
  await expect
    .poll(
      () =>
        page.evaluate(async (id) => {
          const store = window.__store!
          await store.getState().fetchWorktrees(id)
          return store.getState().worktreesByRepo[id]?.length ?? 0
        }, repoId),
      { timeout: 30_000, message: 'the project without a lead has no workspace' }
    )
    .toBeGreaterThan(0)
  return repoId
}

/**
 * Clicks a project's first workspace in the one list. Why its workspace: the one list has no project
 * rows; a project opens through its workspaces, and a lead's through the lead row in its card.
 */
export async function clickTeamSidebarProject(body: Locator, repoId: string): Promise<void> {
  const worktreeId = await body
    .page()
    .evaluate((id) => window.__store!.getState().worktreesByRepo[id]?.[0]?.id ?? null, repoId)
  expect(worktreeId, `project ${repoId} has no workspace in the list`).toBeTruthy()
  const row = body.locator(`[data-worktree-id="${worktreeId}"]`).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await row.click()
}
