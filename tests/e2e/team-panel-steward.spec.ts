import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { homeMembers, openLeadHome, openMemberHome } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

const WIDTHS = [1440, 768, 390, 320]
const haiku = { model: 'claude-haiku-5-5', effort: 'low' }
const sonnet = { model: 'claude-sonnet-5-5', effort: 'medium' }
const opus = { model: 'claude-opus-5-5', effort: 'high' }

const decision = (at: number, moment: string, from: object, to: object, applied = true) => ({
  at,
  moment,
  phase: moment === 'plan' ? 'map' : 'implement',
  from,
  to,
  applied,
  source: 'plan',
  why: moment
})

const stewardReport = (ticket: string, over: Record<string, unknown>) => ({
  version: 1,
  session: `session-${ticket}`,
  ticket,
  ...opus,
  phase: 'implement',
  plan: 'plan',
  planSource: 'lead',
  standDown: null,
  pinned: { model: false, effort: false },
  stepsSeen: 4,
  decisions: [],
  ...over
})

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

// Why: a capture taken mid-transition shows half a card (ORCA-1125).
async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((one) => one.effect?.getComputedTiming().endTime !== Infinity)
        .map((one) => one.finished.catch(() => undefined))
    )
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
}

// ORCA-1242 PR 3b: with Jev's router off, the Orca steward's pick shows on the member's card, the
// lead's Team list and the member's terminal header; with Jev routing it credits Jev; a pin is kept.
test("Team cards show the Orca steward's model choice and its moves", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  const agent = createStdinLoggingAgent()
  try {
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
    await writeSettings(orcaPage, {
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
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
    const endpoint = await readHookEndpoint(electronApp)
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Steward',
      from: lead
    })
    await expect
      .poll(async () => {
        const listed = await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
        return listed.result.worktrees.some((one) => one.id === worktreeId)
      })
      .toBe(true)
    const member = async (ticket: string) => {
      const displayName = `${ticket} Steward`
      const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        taskTitle: displayName,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
      const started = await client.call<{
        effects: { kind: string; role?: string; id?: string }[]
      }>('orchestration.workerStart', {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName,
        agent: 'codex',
        timeoutMs: 20_000
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
      const terminal = listed.result.terminals.find((one) => one.handle === handle)
      expect(terminal, `the ${ticket} terminal is not listed`).toBeTruthy()
      return {
        ticket,
        handle: handle!,
        paneKey: `${terminal!.tabId}:${terminal!.leafId}`,
        worktreeId: terminal!.worktreeId
      }
    }
    const raised = await member('ORCA-9101')
    const routed = await member('ORCA-9102')
    const pinned = await member('ORCA-9103')
    // Why: a pane joins its lead's fleet once its hooks report.
    for (const one of [raised, routed, pinned]) {
      await emitCodexHookStatus(endpoint, {
        paneKey: one.paneKey,
        worktreeId: one.worktreeId,
        state: 'working',
        prompt: `Work on ${one.ticket}`
      })
    }
    const t0 = Date.now() - 120_000

    // Each pane posts its steward on its own state poll, as the member's plugin does.
    const reports: [Awaited<ReturnType<typeof member>>, Record<string, unknown>][] = [
      [
        raised,
        stewardReport(raised.ticket, {
          decisions: [
            decision(t0, 'plan', haiku, sonnet),
            {
              ...decision(t0 + 60_000, 'edit', sonnet, opus),
              // ORCA-1350: the raise read a warm 1 h cache and paid its rewrite.
              cache: {
                warm: true,
                known: true,
                ttl: '1h',
                contextTokens: 120_000,
                why: 'upward',
                extraUsd: 0.79,
                breakEven: null
              }
            }
          ]
        })
      ],
      [
        routed,
        stewardReport(routed.ticket, {
          standDown: 'router',
          decisions: [decision(t0, 'edit', sonnet, opus, false)]
        })
      ],
      [
        pinned,
        stewardReport(pinned.ticket, {
          ...sonnet,
          pinned: { model: true, effort: true },
          decisions: [decision(t0, 'edit', sonnet, sonnet, false)]
        })
      ]
    ]
    const report = async (): Promise<void> => {
      for (const [one, steward] of reports) {
        await client.call<OrchestratorGameState>('game.state', {
          worktreeId: one.worktreeId,
          terminalHandle: one.handle,
          paneKey: one.paneKey,
          steward,
          ...(one === routed
            ? {
                advisor: {
                  version: 1,
                  model: 'Opus 5.5',
                  effort: 'high',
                  line: 'jev · model: Opus 5.5 · high effort · code floor (Jev: code)',
                  routedModel: 'claude-opus-5-5',
                  sessionModel: 'claude-sonnet-5-5',
                  pinned: { model: false, effort: false }
                }
              }
            : {})
        })
      }
    }
    await expect
      .poll(
        async () => {
          await report()
          const state = (
            await client.call<OrchestratorGameState>('game.state', {
              worktreeId,
              terminalHandle: lead,
              paneKey: pane.paneKey
            })
          ).result
          return state.agents
            .filter((one) => one.isMember)
            .map((one) => [one.displayName, one.steward?.model ?? null, one.steward?.standDown])
            .sort()
        },
        { timeout: 30_000 }
      )
      .toEqual([
        ['ORCA-9101 Steward', 'claude-opus-5-5', null],
        ['ORCA-9102 Steward', 'claude-opus-5-5', 'router'],
        ['ORCA-9103 Steward', 'claude-sonnet-5-5', null]
      ])

    // The durable log: one file per ticket, each decision once although every poll resends it.
    await report()
    const logDir = path.join(userDataDir, 'orchestrator-game-steward')
    const linesOf = (ticket: string): string[] => {
      const file = readdirSync(logDir).find((one) => one.endsWith(`.${ticket}.steward.jsonl`))
      return file ? readFileSync(path.join(logDir, file), 'utf8').trim().split('\n') : []
    }
    await expect.poll(() => linesOf('ORCA-9101').length).toBe(2)
    expect(JSON.parse(linesOf('ORCA-9101')[1]!)).toMatchObject({
      session: 'session-ORCA-9101',
      moment: 'edit',
      to: opus
    })

    // The Team tab's cards are the lead Home's member rows; a card's model and detail are on the
    // member's Home (ORCA-1652), so each card below is that Home, opened from the lead's.
    const panel = await openLeadHome(orcaPage, { timeout: 90_000 })
    const cards = homeMembers(orcaPage)
    await expect(cards).toHaveCount(3, { timeout: 90_000 })
    // Why by key: a member row never prints its raw ticket id (owner rule, the duplicate guard).
    const openCard = async (one: { paneKey: string }) => {
      await openLeadHome(orcaPage)
      return openMemberHome(orcaPage, { paneKey: one.paneKey })
    }
    const model = panel.locator('[data-agent-home-meta] [data-team-model]')
    // ORCA-1692: a raise a minute ago shows the shared mark; a hold or a kept pick does not.
    // Once, on the steward's face in the member Home's header (owner, ORCA-1692).
    const mark = panel.locator('[data-team-steward-mark]')
    await openCard(raised)
    await expect(model).toHaveText('Sonnet 5.5 → Opus 5.5 · high')
    await expect(mark).toHaveCount(1)
    await expect(
      panel.locator('[data-agent-home-header] [data-agent-home-steward] [data-team-steward-mark]')
    ).toHaveCount(1)
    await expect(mark).toContainText('↑')
    await openCard(routed)
    await expect(model).toHaveText('Sonnet 5.5 → Opus 5.5 · high')
    await expect(mark).toHaveCount(0)
    await openCard(pinned)
    await expect(model).toHaveText('Sonnet 5.5 · medium')
    await expect(mark).toHaveCount(0)
    await openLeadHome(orcaPage)

    await orcaPage.addStyleTag({
      content: '[data-agent-home] { scrollbar-width: auto; scrollbar-color: auto }'
    })
    const capture = async (name: string, height: number, target?: () => Promise<void>) => {
      await report()
      for (const width of WIDTHS) {
        await orcaPage.setViewportSize({ width, height })
        for (const theme of ['dark', 'light'] as const) {
          await setTheme(orcaPage, theme)
          await target?.()
          await settled(orcaPage)
          const where = `${name} ${width}px ${theme}`
          const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
          expect(overflow, `panel overflows: ${where}`).toBeLessThanOrEqual(0)
          const listOverflow = await panel
            .locator('[data-agent-home-section="now"], [data-agent-home-section="work"]')
            .first()
            .evaluate((node: HTMLElement) => node.scrollWidth - node.clientWidth)
          expect(listOverflow, `list scrolls sideways: ${where}`).toBeLessThanOrEqual(0)
          await panel.screenshot({
            animations: 'disabled',
            path: testInfo.outputPath(`${name}-${width}-${theme}.png`)
          })
        }
      }
    }
    await capture('list', 720)

    // The detail says why: the steward's reason; its plan and moves open from its face.
    const pinnedCard = await openCard(pinned)
    await expect(pinnedCard.locator('[data-team-detail="modelChoice"] dd')).toHaveText(
      'kept the model pinned at launch (Orca steward)'
    )
    const routedCard = await openCard(routed)
    await expect(routedCard.locator('[data-team-detail="modelChoice"] dd')).toHaveText(
      'code floor (Jev: code)'
    )
    const raisedCard = await openCard(raised)
    await expect(raisedCard.locator('[data-team-detail="modelChoice"] dd')).toHaveText(
      'editing code (Orca steward)'
    )
    // The member Home shows the steward as a face in its header, no loose line in the card; its
    // hover names the last change and a click opens its moves (owner, ORCA-1692).
    const face = raisedCard.locator('[data-agent-home-header] [data-agent-home-steward]')
    await expect(face).toHaveAttribute(
      'aria-label',
      /^Orca steward: Last change: ↑ Up to Opus 5\.5 · high, /
    )
    await expect(raisedCard.locator('[data-team-steward-step]')).toHaveCount(0)
    await expect(raisedCard.locator('[data-team-card-detail]')).not.toContainText('Steward ·')
    await capture('card-face', 900, async () => {
      await raisedCard.evaluate((node) => node.scrollIntoView({ block: 'start' }))
    })
    const tip = orcaPage
      .locator('[data-slot="tooltip-content"]')
      .filter({ hasText: 'Orca steward' })
    // Why wait for the tip to go: a re-hover while the old tip is still closing gets closed by it.
    const leave = async () => {
      await orcaPage.mouse.move(0, 0)
      await expect(tip).toHaveCount(0)
    }
    const showTip = async () => {
      await leave()
      await face.hover()
      await expect(tip).toBeVisible()
    }
    await showTip()
    await expect(tip).toContainText("Picks each agent's model and effort as its work changes.")
    await expect(tip).toContainText('Last change: ↑ Up to Opus 5.5 · high')
    // Re-hovers only when a resize closed the tip: the theme changes under a still pointer.
    await capture('card-face-hover', 900, async () => {
      if (!(await tip.isVisible())) {
        await showTip()
      }
      await expect(tip).toBeVisible()
    })
    await leave()
    await face.click()
    const detail = orcaPage.locator('[data-agent-home-steward-changes]')
    await expect(detail.locator('[data-team-steward-plan]')).toHaveText(
      "Following the lead's plan · implement"
    )
    await expect(detail.locator('[data-team-steward-step]')).toHaveCount(2)
    await expect(detail.locator('[data-team-steward-step]').last()).toContainText(
      'editing code · Sonnet 5.5 · medium → Opus 5.5 · high'
    )
    await expect(detail.locator('[data-team-steward-cache="warm"]')).toHaveText(
      /^\S.* the cache was warm · 1 h · 120k tokens: the work needed a bigger model$/
    )
    await expect(detail).not.toContainText('a new effort from the next turn')
    await capture('card', 900, async () => {
      await raisedCard.evaluate((node) => node.scrollIntoView({ block: 'start' }))
    })

    // The same card in Spanish; the steward keeps its name, as Jev does.
    await writeSettings(orcaPage, { uiLanguage: 'es' })
    await expect(raisedCard.locator('[data-team-detail="modelChoice"] dd')).toHaveText(
      'editando código (Orca steward)'
    )
    await expect(detail.locator('[data-team-steward-plan]')).toHaveText(
      'Sigue el plan del lead · implement'
    )
    await expect(detail.locator('[data-team-steward-cache]')).toHaveText(
      /^\S.* la caché estaba caliente · 1 h · 120k tokens: el trabajo pedía un modelo mayor$/
    )
    await capture('card-es', 900, async () => {
      await raisedCard.evaluate((node) => node.scrollIntoView({ block: 'start' }))
    })
    await writeSettings(orcaPage, { uiLanguage: 'en' })

    // Opening the card opens the member's terminal, whose header says the same.
    await raisedCard.locator('[data-agent-home-header] [data-team-open-terminal]').click()
    const header = orcaPage.locator(
      `[data-terminal-overlay-tab-id="${raised.paneKey.split(':')[0]}"] [data-team-member-header]`
    )
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    await expect(header).toContainText(
      'Sonnet 5.5 → Opus 5.5 · high · editing code (Orca steward)',
      { timeout: 30_000 }
    )
    await report()
    for (const width of WIDTHS) {
      await orcaPage.setViewportSize({ width, height: 900 })
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        await settled(orcaPage)
        await orcaPage.screenshot({ path: testInfo.outputPath(`header-${width}-${theme}.png`) })
      }
    }
  } finally {
    agent.dispose()
  }
})
