import { test, expect } from './helpers/orca-app'
import { setTheme, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActiveTerminalManager, waitForPaneIdentitySnapshot } from './helpers/terminal'

// Why by panel width: a desktop window stays wide; the person resizes the panel. 2000 clamps to max.
const PANEL_WIDTHS = [
  ['min', 220],
  ['default', 350],
  ['max', 2000]
] as const

// ORCA-1148 (P3): V30's Historial, the tools the agent finished, under the selected session's facts.
test('Activity lists the selected agent’s finished tools as its History', async ({
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  const hasPaneManager = await waitForActiveTerminalManager(orcaPage, 30_000)
    .then(() => true)
    .catch(() => false)
  test.skip(!hasPaneManager, 'This Electron run never mounts the live TerminalPane manager.')
  const snapshot = await waitForPaneIdentitySnapshot(orcaPage, 1)
  const paneKey = `${snapshot.tabId}:${snapshot.panes[0]!.leafId}`
  await writeSettings(orcaPage, { uiLanguage: 'es' })

  // Three tools in one turn, as hooks report them: each is finished once the next one starts.
  await orcaPage.evaluate((paneKey) => {
    const state = window.__store!.getState()
    const start = Date.now() - 60_000
    const tools: [string, string][] = [
      ['Read', 'merge-queue.md'],
      ['Bash', 'gh run list --event merge_group'],
      ['Edit', 'tooltip.tsx']
    ]
    tools.forEach(([toolName, toolInput], index) => {
      state.setAgentStatus(
        paneKey,
        {
          state: 'working',
          prompt: 'Check how the merge queue is doing',
          agentType: 'claude',
          toolName,
          toolInput
        },
        'Claude main',
        { updatedAt: start + index * 1_000, stateStartedAt: start }
      )
    })
    state.setRightSidebarOpen(true)
    state.setRightSidebarTab('team')
  }, paneKey)

  const panel = orcaPage.getByTestId('team-panel')
  const history = panel.locator('[data-team-activity="selected"] [data-team-activity-history]')
  await expect(history.getByRole('heading')).toHaveText('Historial', { timeout: 30_000 })
  // ORCA-1508: V30 words each step in the past tense and a shell step as its command.
  await expect(history.locator('li')).toHaveText([
    'Leyó merge-queue.md',
    'gh run list --event merge_group'
  ])

  await orcaPage.setViewportSize({ width: 1440, height: 900 })
  for (const [name, width] of PANEL_WIDTHS) {
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    for (const theme of THEMES) {
      await setTheme(orcaPage, theme)
      await expect(history).toBeVisible()
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`activity-history-${name}-${theme}.png`)
      })
    }
  }
})
