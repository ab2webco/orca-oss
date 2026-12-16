/**
 * ORCA-1730 PR 3: upstream 1.4.309's Agent CLI updates. The host check runs for real over the runtime
 * RPC (before this port no host answered it). The reminder card is seeded with one update, because
 * the E2E host has no outdated CLI to find; unit tests cover the check, run and auto-update logic.
 */
import type { Page } from '@stablyai/playwright-test'
import type { GlobalSettings } from '../../src/shared/global-settings-types'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { THEMES, setTheme } from './helpers/settings-window'

const ROW = 'Agent CLI updates'

async function mainSettings(page: Page): Promise<GlobalSettings> {
  return page.evaluate(() => window.api.settings.get())
}

function seedCodexUpdate(page: Page): Promise<void> {
  return page.evaluate(() => {
    window.__store!.setState({
      agentCliUpdates: new Map([
        [
          '',
          {
            updates: [
              {
                agent: 'codex',
                installedVersion: '0.130.0',
                latestVersion: '0.131.0',
                command: 'codex update',
                runnable: true
              }
            ],
            runs: {}
          }
        ]
      ])
    } as never)
  })
}

test('the host answers the agent CLI check and the reminder card follows the mode', async ({
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentCliUpdateMode: 'remind', checkAgentCliUpdates: true })

  const failures: string[] = []
  orcaPage.on('console', (message) => {
    if (message.text().includes('[agent-cli-update] check failed')) {
      failures.push(message.text())
    }
  })
  // The real check on this computer: it must reach the host and come back, whatever is installed.
  await orcaPage.evaluate(() => window.__store!.getState().checkAgentCliUpdates({ kind: 'local' }))
  expect(failures).toEqual([])
  await expect
    .poll(() => orcaPage.evaluate(() => window.__store!.getState().agentCliUpdates.has('')))
    .toBe(true)

  await seedCodexUpdate(orcaPage)
  const card = orcaPage.getByRole('complementary', { name: 'Agent CLI updates' })
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card.getByRole('button', { name: 'Update 1' })).toBeVisible()
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    await orcaPage.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`agent-cli-update-card-${theme}.png`)
    })
  }

  await writeSettings(orcaPage, { agentCliUpdateMode: 'off', checkAgentCliUpdates: false })
  await expect(card).toHaveCount(0)
})

test('Settings > Agents saves Off, Update reminder and Auto-update', async ({
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentCliUpdateMode: 'remind', checkAgentCliUpdates: true })
  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  const row = orcaPage.getByRole('radiogroup', { name: ROW })
  await expect(row).toBeVisible({ timeout: 15_000 })
  await expect(row.getByRole('radio', { name: 'Update reminder' })).toHaveAttribute(
    'aria-checked',
    'true'
  )
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    await row.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await orcaPage.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`agent-cli-updates-settings-${theme}.png`)
    })
  }

  for (const [label, mode, check] of [
    ['Auto-update', 'auto', true],
    ['Off', 'off', false],
    ['Update reminder', 'remind', true]
  ] as const) {
    await row.getByRole('radio', { name: label }).click()
    await expect
      .poll(async () => {
        const settings = await mainSettings(orcaPage)
        return [settings.agentCliUpdateMode, settings.checkAgentCliUpdates]
      })
      .toEqual([mode, check])
    await expect(row.getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true')
  }
})
