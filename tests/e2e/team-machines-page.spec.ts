import { test, expect } from './helpers/orca-app'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { writeSettings } from './helpers/settings-write'
import { openHostsBoard } from './helpers/team-machines-seed'

// ORCA-1652: Machines is a rail page, the one home of host health; Settings no longer holds it.
test('the Machines rail page holds every host, with this one first and an offline one with its last signal, and Settings holds none', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  const agent = createStdinLoggingAgent()
  try {
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    const page = await openHostsBoard(electronApp, orcaPage, agent.command)
    const card = (name: string) => page.locator(`[data-team-machine="${name}"]`)

    // This machine first, then the paired hosts, each with its system when known.
    await expect(card('nas-02')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-team-machine]').first()).toHaveAttribute(
      'data-team-machine',
      'local'
    )
    await expect(card('local').locator('[data-team-machine-platform]')).toHaveText(
      /^(macOS|Linux|Windows)$/
    )
    // The offline host says when it last answered and offers Reconnect on its card.
    await expect(card('nas-02')).toContainText('Offline')
    await expect(card('nas-02').locator('[data-team-machine-last-signal]')).toHaveText(
      /^Last signal \d+ min ago$/
    )
    await expect(card('nas-02').locator('[data-team-machine-reconnect]')).toBeVisible()
    // A paired host's ⋯ holds its settings and Forget; this machine has no menu.
    await expect(card('local').locator('[data-team-machine-menu]')).toHaveCount(0)
    await card('studio').locator('[data-team-machine-menu]').click()
    await expect(orcaPage.locator('[data-team-machine-settings]')).toBeVisible()
    await expect(orcaPage.locator('[data-team-machine-forget]')).toBeVisible()
    await orcaPage.keyboard.press('Escape')

    // Settings › Orchestration no longer carries a hosts board.
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.openSettingsTarget({ pane: 'orchestration', repoId: null })
      state.openSettingsPage()
    })
    await expect(orcaPage.locator('[data-settings-section="team-hosts"]')).toHaveCount(0)
    await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())

    for (const theme of ['dark', 'light'] as const) {
      await writeSettings(orcaPage, { theme })
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
      await orcaPage.mouse.move(0, 0)
      await orcaPage.waitForTimeout(300)
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`machines-page-${theme}.png`)
      })
    }
  } finally {
    agent.dispose()
  }
})
