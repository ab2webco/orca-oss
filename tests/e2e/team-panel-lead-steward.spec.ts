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
// ORCA-1692: the steward is a face in the lead's header, beside the advisor's when there is one.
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
  // No steward report yet: no face in the header.
  await expect(card.locator('[data-agent-home-steward]')).toHaveCount(0)
  await orcaPage.setViewportSize({ width: 1440, height: 900 })
  await panel.screenshot({ animations: 'disabled', path: testInfo.outputPath('before.png') })

  const t0 = Date.now() - 120_000
  const moves = [
    decision(t0, 'lead-watch', 'watching', opus('medium'), opus('low')),
    decision(t0 + 30_000, 'lead-review', 'reviewing', opus('low'), opus('high')),
    // An older mod's no-op: the card never shows a move that changed nothing.
    decision(t0 + 45_000, 'lead-decide', 'deciding', opus('high'), opus('high')),
    decision(t0 + 60_000, 'lead-watch', 'watching', opus('high'), opus('low')),
    decision(t0 + 90_000, 'person', 'deciding', opus('low'), opus('high'))
  ]
  let decisions: ReturnType<typeof decision>[] = []
  let withAdvisor = false
  const report = () =>
    client.call<OrchestratorGameState>('game.state', {
      worktreeId,
      terminalHandle: lead,
      paneKey: pane.paneKey,
      steward: {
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
        decisions
      },
      ...(withAdvisor
        ? {
            advisor: {
              version: 1,
              model: 'Opus 5.5',
              effort: 'high',
              line: 'Two members wait on review.',
              pinned: { model: false, effort: false }
            }
          }
        : {})
    })
  const reported = async () =>
    (await report()).result.agents.find((one) => one.isLeader)?.steward?.phase

  const face = card.locator('[data-agent-home-header] [data-agent-home-steward]')
  const advisor = card.locator('[data-agent-home-header] [data-agent-home-advisor]')
  const arrow = face.locator('[data-team-steward-mark]')
  const tip = orcaPage.locator('[data-slot="tooltip-content"]').filter({ hasText: 'Orca steward' })
  // Why in steps: a person's pointer crosses the page on its way off the face; one jump to (0, 0)
  // sent no move after the leave, and the tooltip's grace area may keep it from reopening.
  const showTip = async () => {
    await orcaPage.mouse.move(0, 0, { steps: 12 })
    await face.hover()
    await expect(tip).toBeVisible()
  }
  // Measures, without failing, whether a re-hover after a one-jump leave reopens the tooltip.
  const oneJumpRehover = async (when: string) => {
    await face.hover()
    await expect(tip).toBeVisible()
    await orcaPage.mouse.move(0, 0)
    await face.hover()
    const shown = await tip
      .waitFor({ state: 'visible', timeout: 3_000 })
      .then(() => true)
      .catch(() => false)
    testInfo.annotations.push({ type: 'one-jump-rehover', description: `${when}: ${shown}` })
    await orcaPage.mouse.move(0, 0, { steps: 12 })
  }
  // The narrowest panel and a wide one, each in both themes, with the face's hover open.
  const capture = async (name: string) => {
    for (const [width, px] of [PANEL_WIDTHS[0], PANEL_WIDTHS[2]]) {
      await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), px)
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        await report()
        const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
        expect(overflow, `panel overflows: ${name} ${width} ${theme}`).toBeLessThanOrEqual(0)
        await showTip()
        const panelWidth = Math.round((await panel.boundingBox())!.width)
        await orcaPage.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`${name}-${width}-${panelWidth}px-${theme}.png`)
        })
      }
    }
    await orcaPage.mouse.move(0, 0, { steps: 12 })
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarWidth(350))
  }

  for (const shown of ['no-advisor', 'advisor'] as const) {
    withAdvisor = shown === 'advisor'
    // Why plugins: the advisor reaches the lead's header only through its plugin.
    await writeSettings(orcaPage, { pluginSystemEnabled: withAdvisor })

    // A steward that has made no change yet: its face, no arrow, and no loose line under the header.
    decisions = []
    await expect.poll(reported).toBe('deciding')
    await expect(face).toBeVisible({ timeout: 30_000 })
    await expect(advisor).toHaveCount(withAdvisor ? 1 : 0, { timeout: 30_000 })
    if (withAdvisor) {
      // Beside the advisor's face, after it.
      const [a, f] = [(await advisor.boundingBox())!, (await face.boundingBox())!]
      expect(Math.abs(a.y - f.y)).toBeLessThanOrEqual(2)
      expect(f.x).toBeGreaterThan(a.x)
    }
    await expect(face).toHaveAttribute('aria-label', 'Orca steward: No change yet')
    await expect(arrow).toHaveCount(0)
    await expect(card).not.toContainText('no change yet')
    await expect(card.locator('[data-team-steward-step]')).toHaveCount(0)
    await showTip()
    await expect(tip).toContainText("Picks each agent's model and effort as its work changes.")
    await expect(tip).toContainText('No change yet')
    await oneJumpRehover(`${shown} no change`)
    await capture(`${shown}-no-change`)

    // A raise half a minute ago: one arrow, on the face, and the hover names the change.
    decisions = moves
    await expect.poll(async () => (await report(), arrow.count()), { timeout: 30_000 }).toBe(1)
    await expect(arrow).toHaveText('↑')
    await expect(card.locator('[data-team-steward-mark]')).toHaveCount(1)
    await expect(face).toHaveAttribute(
      'aria-label',
      /^Orca steward: Last change: ↑ Up to Opus 5\.5 · high, /
    )
    await showTip()
    await expect(tip).toContainText('Last change: ↑ Up to Opus 5.5 · high')
    await capture(`${shown}-recent-change`)
  }

  // A click opens its latest moves, never the lead-decide no-op, and no explainer.
  await face.click()
  const changes = orcaPage.locator('[data-agent-home-steward-changes]')
  await expect(changes.locator('[data-team-steward-step]')).toHaveCount(4)
  await expect(changes.locator('[data-team-steward-step="lead-decide"]')).toHaveCount(0)
  await expect(changes.locator('[data-team-steward-plan]')).toHaveCount(0)
  await expect(changes.locator('[data-team-steward-step]').first()).toContainText(
    'waiting on the members · Opus 5.5 · medium → Opus 5.5 · low'
  )
  await expect(changes.locator('[data-team-steward-step]').nth(1)).toContainText(
    "reading a member's report or diff"
  )
  await expect(changes.locator('[data-team-steward-step]').last()).toContainText(
    'you asked the lead'
  )
  await expect(changes).not.toContainText('next turn')
  for (const [name, width] of [PANEL_WIDTHS[0], PANEL_WIDTHS[2]]) {
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await expect(changes.locator('[data-team-steward-step]').last()).toBeInViewport()
      const panelWidth = Math.round((await panel.boundingBox())!.width)
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`changes-${name}-${panelWidth}px-${theme}.png`)
      })
    }
  }
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarWidth(350))

  await writeSettings(orcaPage, { uiLanguage: 'es' })
  await expect(changes.locator('[data-team-steward-step]').last()).toContainText(
    'le pediste algo al lead'
  )
  await orcaPage.screenshot({ animations: 'disabled', path: testInfo.outputPath('changes-es.png') })
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await orcaPage.keyboard.press('Escape')
  await expect(changes).toHaveCount(0)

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
  await leadPage.locator('[data-agent-home-back]').click()
  await expect(leadPage).toHaveCount(0)
  await expect(face).toBeVisible()
})
