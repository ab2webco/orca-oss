/**
 * ORCA-1730: Settings > Agents in upstream 1.4.309's order. Each control on the page is driven
 * here and read back from the main-process settings, and the page is captured in light and dark.
 */
import type { Page } from '@stablyai/playwright-test'
import type { GlobalSettings } from '../../src/shared/global-settings-types'
import type { TuiAgent } from '../../src/shared/tui-agent'
import { test, expect } from './helpers/orca-app'
import { waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { THEMES, setTheme } from './helpers/settings-window'

const DETECTED: TuiAgent[] = ['claude', 'codex', 'gemini']

async function mainSettings(page: Page): Promise<GlobalSettings> {
  return page.evaluate(() => window.api.settings.get())
}

async function openAgentsPane(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  await expect(page.locator('[data-settings-section="agents"]')).toBeVisible({ timeout: 15_000 })
  await page.evaluate((ids) => window.__store!.setState({ detectedAgentIds: ids }), DETECTED)
  await expect(page.locator('[data-agent-row="claude"]')).toBeVisible({ timeout: 15_000 })
}

test('Settings → Agents: Open agents as, New agents and the local group save what they show', async ({
  orcaPage
}, testInfo) => {
  await waitForSessionReady(orcaPage)
  await writeSettings(orcaPage, {
    agentDefaultSurface: 'terminal',
    nativeChatProviders: {},
    experimentalNativeChat: false,
    defaultTuiAgent: null,
    agentWorkspaceTrustEnabled: true
  })
  await openAgentsPane(orcaPage)

  const surface = orcaPage.getByRole('radiogroup', { name: 'Open agents as' })
  await expect(surface.getByRole('radio')).toHaveCount(2)
  await expect(surface.getByRole('radio', { name: /Terminal/ })).toBeChecked()

  // Open agents as: Chat writes the new key, mirrors the old pair and turns the chat view on.
  await surface.getByText('Chat', { exact: true }).click()
  await expect.poll(async () => (await mainSettings(orcaPage)).agentDefaultSurface).toBe('chat')
  const chat = await mainSettings(orcaPage)
  expect(chat.openAgentTabsInChatByDefault).toBe(true)
  expect(chat.experimentalNativeChat).toBe(true)

  // Choose per agent lands on an Installed row's Chat | CLI, and Codex can keep its terminal.
  await orcaPage.getByRole('button', { name: 'Choose per agent' }).click()
  await expect(orcaPage.locator('[data-agent-opens-as] [role="radio"]:focus')).toHaveCount(1)
  const codexChoice = orcaPage.getByRole('radiogroup', { name: 'Open Codex as' })
  await expect(codexChoice.getByRole('radio', { name: 'Chat' })).toHaveAttribute(
    'aria-checked',
    'true'
  )
  await codexChoice.getByRole('radio', { name: 'CLI' }).click()
  await expect
    .poll(async () => (await mainSettings(orcaPage)).nativeChatProviders?.codex)
    .toBe(false)
  // Gemini has no chat here, so its row offers no choice.
  await expect(orcaPage.locator('[data-agent-opens-as="gemini"]')).toHaveCount(0)

  // Default agent: upstream's menu, saved as defaultTuiAgent.
  await orcaPage.getByRole('combobox', { name: 'Default agent' }).click()
  await orcaPage.getByRole('option', { name: 'Codex' }).click()
  await expect.poll(async () => (await mainSettings(orcaPage)).defaultTuiAgent).toBe('codex')

  // Permissions: Full access writes each agent's own skip flag.
  await orcaPage.getByRole('button', { name: 'Agent permissions' }).click()
  await orcaPage.getByRole('menuitemradio', { name: /Full access/ }).click()
  await expect
    .poll(async () => (await mainSettings(orcaPage)).agentDefaultArgs?.claude)
    .toBe('--dangerously-skip-permissions')

  // Trust the folder: the switch main reads before every trust write.
  const trust = orcaPage.getByRole('switch', { name: 'Trust the folder when Orca starts an agent' })
  await expect(trust).toBeChecked()
  await trust.click()
  await expect
    .poll(async () => (await mainSettings(orcaPage)).agentWorkspaceTrustEnabled)
    .toBe(false)

  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    for (const [name, locator] of [
      ['open-as', surface],
      ['new-agents', orcaPage.getByRole('heading', { name: 'New agents' })],
      ['installed', orcaPage.locator('[data-agent-row="claude"]')],
      ['local-group', trust]
    ] as const) {
      await locator.evaluate((element) => element.scrollIntoView({ block: 'start' }))
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`agents-${name}-${theme}.png`)
      })
    }
  }
})
