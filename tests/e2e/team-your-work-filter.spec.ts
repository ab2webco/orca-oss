/**
 * ORCA-1148: a dispatched member's request reads as its task, never as the raw brief, on the
 * Workspaces rows that kept the sessions when the no-team Activity view went (ORCA-1652).
 */
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { worktreeRow } from './worktree-row-locators'

const WIDTHS = [1440, 768, 390, 320]
const BRIEF = [
  '<pasted_content id="e1f9">',
  'You are working inside Orca Lab, a multi-agent IDE. You are a dispatched worker.',
  "Your coordinator's terminal handle is: term_e2e",
  'Your task ID is: task_e2e',
  '',
  '=== TASK ===',
  'Answer the WAINBOX-121 inbox thread'
].join('\n')

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(() =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

test('a dispatched request reads as its task on the Workspaces rows', async ({
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await orcaPage.evaluate(
    ({ worktreeId: id, brief }) => {
      const store = window.__store!
      const tab = store.getState().tabsByWorktree[id]![0]!
      const seed = (n: number, state: 'working' | 'done' | 'blocked', prompt: string) =>
        store
          .getState()
          .setAgentStatus(
            `${tab.id}:00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
            { state, prompt, agentType: 'claude' },
            'Claude',
            { updatedAt: Date.now(), stateStartedAt: Date.now() },
            { tabId: tab.id, terminalHandle: `your-work-${n}`, worktreeId: id }
          )
      // Why one session: a Workspaces row draws its agent's line only when it is the only one.
      seed(1, 'blocked', brief)
      if (!store.getState().worktreeCardProperties.includes('inline-agents')) {
        store
          .getState()
          .setWorktreeCardProperties([...store.getState().worktreeCardProperties, 'inline-agents'])
      }
    },
    { worktreeId, brief: BRIEF }
  )
  // The no-team Activity view and its filters were removed (ORCA-1652); the sessions stay on the
  // Workspaces rows, where a dispatched request must still read as its task.
  await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="workspaces"]').click()
  const card = worktreeRow(orcaPage, worktreeId)
  const rows = card.locator('[data-sidebar-solo-row]')
  await expect(rows).toHaveCount(1, { timeout: 30_000 })
  await expect(rows).toContainText('Answer the WAINBOX-121 inbox thread')
  await expect(card).not.toContainText('pasted_content')
  await expect(card).not.toContainText('You are working inside')

  for (const width of WIDTHS) {
    await orcaPage.setViewportSize({ width, height: 900 })
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await orcaPage.screenshot({
        path: testInfo.outputPath(`your-work-rows-${width}-${theme}.png`)
      })
    }
  }
})
