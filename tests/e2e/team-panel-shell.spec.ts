import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { showTeamView, teamView } from './helpers/agent-home'

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

async function setLanguage(page: Page, uiLanguage: 'en' | 'es'): Promise<void> {
  await writeSettings(page, { uiLanguage })
}

const COPY = {
  en: {
    firstRun: 'No lead in this project',
    startLead: 'Start lead',
    setUp: 'Set up project',
    gear: 'Project settings'
  },
  es: {
    firstRun: 'No hay lead en este proyecto',
    startLead: 'Iniciar lead',
    setUp: 'Configurar proyecto',
    gear: 'Ajustes del proyecto'
  }
} as const

// With no team, the left Team view says how to start one (ORCA-1304), with buttons, never commands.
// Its Your work heading and empty line went with the no-team Activity view (ORCA-1652).
test('with no team, the left Team view offers to start one and its gear opens the project', async ({
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await showTeamView(orcaPage)
  const panel = teamView(orcaPage)
  for (const language of ['en', 'es'] as const) {
    await setLanguage(orcaPage, language)
    const copy = COPY[language]
    // ORCA-1304, ORCA-1652: with no team, the view offers buttons that start one, never commands to type.
    // The header above names the open project, so the notice does not repeat it (ORCA-1783).
    const firstRun = panel.locator('[data-team-sidebar-notice]')
    await expect(firstRun).toContainText(copy.firstRun)
    await expect(firstRun.getByRole('button', { name: copy.startLead })).toBeEnabled()
    await expect(firstRun.getByRole('button', { name: copy.setUp })).toBeEnabled()
    await expect(firstRun).not.toContainText('/orca-game')
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`first-run-${language}-${theme}.png`)
      })
    }
  }

  // ORCA-1328: with no team the gear opens the active worktree's project, not the global section.
  const repoId = await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    const id = state.activeWorktreeId
    return Object.values(state.worktreesByRepo)
      .flat()
      .find((worktree) => worktree.id === id)?.repoId
  })
  expect(repoId).toBeTruthy()
  await setLanguage(orcaPage, 'en')
  await panel.getByRole('button', { name: COPY.en.gear }).click()
  await expect
    .poll(() =>
      orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        return {
          view: state.activeView,
          pane: state.settingsNavigationTarget?.pane ?? null,
          repoId: state.settingsNavigationTarget?.repoId ?? null
        }
      })
    )
    .toEqual({ view: 'settings', pane: 'repo', repoId })
  await expect(orcaPage.locator(`[id="repo-${repoId}-game"]`)).toBeInViewport({ timeout: 15_000 })
})

// ORCA-1652: Start the lead is a real action: a new Claude Agent Teams tab opens in the workspace,
// instead of the panel telling the person what to type.
test('Start the lead opens a Claude Agent Teams tab', async ({ orcaPage }) => {
  const agent = createStdinLoggingAgent()
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      agentCmdOverrides: { 'claude-agent-teams': agent.command }
    })
    await showTeamView(orcaPage)
    const tabCount = () =>
      orcaPage.evaluate(
        (id) => (window.__store!.getState().tabsByWorktree[id] ?? []).length,
        worktreeId
      )
    const before = await tabCount()
    const firstRun = teamView(orcaPage).locator('[data-team-sidebar-notice]')
    await firstRun.getByRole('button', { name: 'Start lead' }).click()
    await expect.poll(tabCount, { message: 'no new tab opened' }).toBe(before + 1)
    // The Claude Agent Teams command started in that tab. Why not its prompt: the lead skill is
    // pasted once the real `claude` process is in front, which this fake agent is not.
    await expect
      .poll(() => agent.readLaunches().length, {
        timeout: 30_000,
        message: 'the new tab never started Claude Agent Teams'
      })
      .toBe(1)
    await expect(firstRun).toBeVisible()
  } finally {
    agent.dispose()
  }
})
