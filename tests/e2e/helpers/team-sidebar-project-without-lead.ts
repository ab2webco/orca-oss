import type { Locator, Page } from '@stablyai/playwright-test'
import { expect } from '@stablyai/playwright-test'
import { evaluateThroughContextSwaps } from './isolated-diff-repo-activation'
import { createShowcaseRepo } from './showcase-repo'

/**
 * Adds 'lumen-app', a real project with no lead, without activating it. Why: a project with a lead
 * opens its team on click (ORCA-1757), so a project's own selection needs one without a lead.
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

/** Clicks a project's row in the Team sidebar, opening the folded Others group when the row sits there. */
export async function clickTeamSidebarProject(body: Locator, repoId: string): Promise<void> {
  const row = body.locator(`[data-team-sidebar-project="${repoId}"]`)
  const folded = body.locator(
    'button[data-team-sidebar-project-group="others"][aria-expanded="false"]'
  )
  await expect(async () => {
    if ((await row.count()) === 0 && (await folded.count()) > 0) {
      await folded.click()
    }
    await expect(row).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await row.click()
}
