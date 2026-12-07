import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

const WIDTHS = [1440, 390]
const opus = (effort: string) => ({ model: 'claude-opus-5-5', effort })

const decision = (at: number, moment: string, phase: string, from: object, to: object) => ({
  at,
  moment,
  phase,
  from,
  to,
  applied: true,
  source: 'default',
  why: moment
})

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

// ORCA-1606: the lead pane's own steward report reaches the lead card, whose open detail shows the
// moves it made between watching, reviewing and deciding; before the report it shows none.
test("the lead card shows the Orca steward's moves in the lead pane", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  await client.call('terminal.send', {
    terminal: lead,
    text: 'node -e "setInterval(() => {}, 1e9)"',
    enter: true
  })
  await expect
    .poll(async () => {
      const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
        terminalHandle: lead,
        project: 'e2e',
        label: 'Lead'
      })
      return registered.result.registered
    })
    .toBe(true)
  await emitCodexHookStatus(await readHookEndpoint(electronApp), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })

  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setRightSidebarOpen(true)
    state.setRightSidebarTab('team')
  })
  const panel = orcaPage.getByTestId('team-panel')
  const card = panel.locator('[data-team-card="lead"]')
  await expect(card).toHaveCount(1, { timeout: 90_000 })
  await card.locator('button[aria-expanded]').first().click()
  await expect(card.locator('[data-team-detail="host"]')).toBeVisible()
  await expect(card.locator('[data-team-detail="steward"]')).toHaveCount(0)
  await orcaPage.setViewportSize({ width: 1440, height: 720 })
  await panel.screenshot({ animations: 'disabled', path: testInfo.outputPath('before.png') })

  const t0 = Date.now() - 120_000
  const steward = {
    version: 1,
    session: 'session-lead',
    ticket: null,
    ...opus('high'),
    phase: 'deciding',
    plan: 'none-yet',
    planSource: null,
    standDown: null,
    pinned: { model: false, effort: false },
    stepsSeen: 9,
    decisions: [
      decision(t0, 'lead-watch', 'watching', opus('medium'), opus('low')),
      decision(t0 + 30_000, 'lead-review', 'reviewing', opus('low'), opus('high')),
      decision(t0 + 60_000, 'person', 'deciding', opus('high'), opus('high'))
    ]
  }
  const report = () =>
    client.call<OrchestratorGameState>('game.state', {
      worktreeId,
      terminalHandle: lead,
      paneKey: pane.paneKey,
      steward
    })
  await expect
    .poll(async () => (await report()).result.agents.find((one) => one.isLeader)?.steward?.phase)
    .toBe('deciding')

  const detail = card.locator('[data-team-detail="steward"] dd')
  await expect(detail.locator('[data-team-steward-step]')).toHaveCount(3, { timeout: 30_000 })
  await expect(detail.locator('[data-team-steward-plan]')).toHaveCount(0)
  await expect(detail.locator('[data-team-steward-step]').first()).toContainText(
    'waiting on the members · Opus 5.5 · medium → Opus 5.5 · low'
  )
  await expect(detail.locator('[data-team-steward-step]').nth(1)).toContainText(
    "reading a member's report or diff"
  )
  await expect(detail.locator('[data-team-steward-step]').last()).toContainText(
    'you asked the lead'
  )
  for (const width of WIDTHS) {
    await orcaPage.setViewportSize({ width, height: 720 })
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await report()
      const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
      expect(overflow, `panel overflows at ${width}px ${theme}`).toBeLessThanOrEqual(0)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`after-${width}-${theme}.png`)
      })
    }
  }

  await writeSettings(orcaPage, { uiLanguage: 'es' })
  await expect(detail.locator('[data-team-steward-step]').last()).toContainText(
    'le pediste algo al lead'
  )
  await panel.screenshot({ animations: 'disabled', path: testInfo.outputPath('after-es.png') })
  await writeSettings(orcaPage, { uiLanguage: 'en' })
})
