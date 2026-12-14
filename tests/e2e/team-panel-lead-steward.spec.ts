import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { openLeadHome } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

// Why the panel's own widths: it is a desktop sidebar, so the window stays a normal one (ORCA-1606).
// Why 2000 for max: the panel clamps it to the widest this window allows.
const PANEL_WIDTHS = [
  ['min', 220],
  ['default', 350],
  ['max', 2000]
] as const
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

  // The Team tab's open lead card is the lead's Home, which has no card to expand (ORCA-1652).
  const panel = await openLeadHome(orcaPage, { timeout: 90_000 })
  const card = panel
  await expect(card.locator('[data-agent-home-header]')).toHaveCount(1)
  // The host reads in the header's facts line; the Home has no separate host row (ORCA-1652).
  await expect(card.locator('[data-agent-home-meta]')).toBeVisible()
  await expect(card.locator('[data-team-detail="steward"]')).toHaveCount(0)
  await orcaPage.setViewportSize({ width: 1440, height: 900 })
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
      // An older mod's no-op: the card never shows a move that changed nothing.
      decision(t0 + 45_000, 'lead-decide', 'deciding', opus('high'), opus('high')),
      decision(t0 + 60_000, 'lead-watch', 'watching', opus('high'), opus('low')),
      decision(t0 + 90_000, 'person', 'deciding', opus('low'), opus('high'))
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

  // Folded by default on the Home: one muted line with the last change, no log, no explainer
  // (owner, ORCA-1652).
  const fold = card.locator('[data-agent-home-lead-detail] [data-team-steward-fold]')
  await expect(fold).toHaveAttribute('aria-expanded', 'false', { timeout: 30_000 })
  await expect(fold).toContainText('Opus 5.5 · high')
  await expect(card.locator('[data-team-steward-step]')).toHaveCount(0)
  await expect(card).not.toContainText('next turn')
  await orcaPage.mouse.move(0, 0)
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(orcaPage, theme)
    await panel.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`folded-${theme}.png`)
    })
  }

  // A click opens the latest moves in place.
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  const detail = card.locator('[data-agent-home-lead-detail]')
  await expect(detail.locator('[data-team-steward-step]')).toHaveCount(4)
  await expect(detail.locator('[data-team-steward-step="lead-decide"]')).toHaveCount(0)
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
  await expect(detail).not.toContainText('next turn')
  await orcaPage.mouse.move(0, 0)
  for (const [name, width] of PANEL_WIDTHS) {
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await report()
      await detail.scrollIntoViewIfNeeded()
      const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
      expect(overflow, `panel overflows at ${name} ${theme}`).toBeLessThanOrEqual(0)
      await expect(detail.locator('[data-team-steward-step]').last()).toBeInViewport()
      const panelWidth = Math.round((await panel.boundingBox())!.width)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`expanded-panel-${name}-${panelWidth}px-${theme}.png`)
      })
    }
  }
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarWidth(350))

  await writeSettings(orcaPage, { uiLanguage: 'es' })
  await expect(detail.locator('[data-team-steward-step]').last()).toContainText(
    'le pediste algo al lead'
  )
  await panel.screenshot({ animations: 'disabled', path: testInfo.outputPath('expanded-es.png') })
  await writeSettings(orcaPage, { uiLanguage: 'en' })

  // The lead's name opens its own page, which keeps the whole log.
  await card.locator('[data-agent-home-open]').first().click()
  const leadPage = orcaPage.locator('[data-agent-home-lead-page]')
  await expect(leadPage).toBeVisible()
  await expect(leadPage.locator('[data-team-steward-step]')).toHaveCount(4)
  // No explainer copy anywhere (owner rule).
  await expect(leadPage).not.toContainText('next turn')
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(orcaPage, theme)
    await panel.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`lead-page-${theme}.png`)
    })
  }
  // Back returns to the Home, with the fold as the owner left it.
  await leadPage.locator('[data-agent-home-back]').click()
  await expect(leadPage).toHaveCount(0)
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
})
