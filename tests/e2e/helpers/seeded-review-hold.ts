import type { ElectronApplication, Page } from '@stablyai/playwright-test'

/**
 * E2E repos have no remote, so the real lookups answer "no review" and overwrite any PR or review a
 * spec seeds in prCache or hostedReviewCache (ORCA-1801). Call it before seeding: new refreshes stay
 * quiet, branch lookups fail (the renderer then keeps its cache) and the renderer drops the answers
 * of refreshes the main process had already queued.
 */
export async function keepSeededReviews(app: ElectronApplication, page: Page): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('gh:enqueuePRRefresh')
    ipcMain.handle('gh:enqueuePRRefresh', () => ({ kind: 'queued' }))
    ipcMain.removeHandler('gh:reportVisiblePRRefreshCandidates')
    ipcMain.handle('gh:reportVisiblePRRefreshCandidates', () => true)
    ipcMain.removeHandler('hostedReview:forBranch')
    ipcMain.handle('hostedReview:forBranch', () => {
      throw new Error('E2E: hosted review lookups are held so seeded reviews stay')
    })
  })
  await page.evaluate(() => {
    window.__store!.setState({ applyGitHubPRRefreshEvent: () => undefined })
  })
}
