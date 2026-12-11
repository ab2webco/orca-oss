/**
 * ORCA-1652 duplicate guard: every screen of the Team layout (the left Team and Workspaces views,
 * the lead's and each member's Home, every rail page and menu) offers each action once, never a
 * disabled control beside an enabled twin, never one ticket id twice in one item, and never raw
 * shell text. One run walks every screen and lists every finding.
 */
import { writeFileSync } from 'node:fs'
import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor } from './helpers/terminal'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { waitForRuntimeWorktree } from './helpers/game-cycle-contract'
import { QUESTION, startLead } from './helpers/team-sidebar-lead'
import {
  CAPTURE,
  QUEUE,
  SMALL_TEAM,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import {
  agentHome,
  closeActionsMenu,
  openActionsMenu,
  openLeadHome,
  openMemberHome,
  openTeamInbox,
  rightSidebar,
  showTeamView,
  teamInbox,
  teamRows,
  teamView
} from './helpers/agent-home'

/** How many of `locator`'s matches a person can see now. */
async function visibleCount(locator: Locator): Promise<number> {
  return locator.evaluateAll(
    (nodes) => nodes.filter((node) => (node as HTMLElement).checkVisibility()).length
  )
}
import { scanScreen, type DuplicateFinding, type ScreenRoots } from './helpers/duplicate-guard'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

/** A finding judged not to be a duplicate to a person; each carries its reason. */
type Allowed = {
  rule: DuplicateFinding['rule']
  name: string
  screen: RegExp
  /** Text the finding's place must hold, so the entry matches this case and no other. */
  where: string
  why: string
}

// Why: the More menu's "On the rail" rows are checkboxes that pin an entry, not a second way to open it.
const PIN_ROWS = [
  'team',
  'workspaces',
  'machines',
  'search',
  'tasks',
  'automations',
  'artifacts',
  'orca lab mobile'
]

const ALLOWLIST: Allowed[] = PIN_ROWS.map((name) => ({
  rule: 'same action twice',
  name,
  screen: /^rail: more$/,
  where: 'role=menuitemcheckbox][data-team-rail-entry=',
  why: 'the More menu pin checkbox shares its label with the entry it pins'
}))

const LIVE_TICKET = 'ORCA-1700'
const PAUSED_TICKET = 'ORCA-1701'

const allowed = (finding: DuplicateFinding): boolean =>
  ALLOWLIST.some(
    (entry) =>
      entry.rule === finding.rule &&
      entry.name === finding.name &&
      entry.screen.test(finding.screen) &&
      finding.where.includes(entry.where)
  )

/** Planted on screen once: each rule must fire on it, or a clean run proves nothing. */
async function guardSelfCheck(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    const box = document.createElement('div')
    box.dataset.duplicateGuardFixture = ''
    box.style.cssText = 'position:fixed;top:48px;right:8px;z-index:2147483647;background:white'
    box.innerHTML =
      '<button aria-disabled="true">Planted action</button><button>Planted action</button>' +
      '<span>PLANT-1</span> <span>PLANT-1</span> <span>planted 2&gt;&amp;1</span>'
    document.querySelector('[data-right-sidebar-root]')!.append(box)
  })
  try {
    const scan = await scanScreen(page, 'guard self-check')
    const planted = ['planted action', 'PLANT-1', '2>&1']
    return [
      ...new Set(scan.findings.filter((one) => planted.includes(one.name)).map((one) => one.rule))
    ].sort()
  } finally {
    await page.evaluate(() => document.querySelector('[data-duplicate-guard-fixture]')?.remove())
  }
}

/** An error's message without terminal colours, short enough to read in the findings list. */
const plain = (error: unknown): string =>
  String(error)
    .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
    .replace(/\s+/g, ' ')
    .slice(0, 500)

const activeView = (page: Page): Promise<string> =>
  page.evaluate(() => window.__store!.getState().activeView)

/** Back on the terminal view with the left Team view shown, as every Home screen starts. */
async function backToTeam(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(page.locator('[role="menu"], [role="dialog"]')).toHaveCount(0)
  await showTeamView(page)
  await expect.poll(() => activeView(page)).toBe('terminal')
}

/** The lead's client and handle, resolved from its pane as startLead did. */
async function leadClient(
  app: ElectronApplication,
  page: Page
): Promise<{ client: RuntimeClient; lead: string; worktreeId: string }> {
  const worktreeId = await waitForActiveWorktree(page)
  const pane = await waitForActivePaneHookDescriptor(page)
  const userDataDir = await app.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  return { client, lead, worktreeId }
}

/** A live member with its own terminal and one message to the lead, and a paused one with none. */
async function addRealMembers(
  app: ElectronApplication,
  page: Page,
  client: RuntimeClient,
  lead: string,
  worktreeId: string
): Promise<() => Promise<void>> {
  await waitForRuntimeWorktree(client, worktreeId)
  // Why its own worktree: a worker in the lead's worktree is not listed as a member.
  const memberWorktreeId = await page.evaluate(async () => {
    const state = window.__store!.getState()
    const repoId = Object.values(state.worktreesByRepo)
      .flat()
      .find((one) => one.id === state.activeWorktreeId)!.repoId
    return (await state.createWorktree(repoId, 'e2e-1700')).worktree.id
  })
  await waitForRuntimeWorktree(client, memberWorktreeId)
  const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
    objective: 'Duplicate guard',
    from: lead
  })
  // Why the name in the title too: game launch titles the task and the terminal alike, so the card
  // and the terminal read one name; a bare ticket here gave the card a roster name (Arthur).
  const task = async (ticket: string, title = ticket): Promise<string> =>
    (
      await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        taskTitle: title,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
    ).result.task.id
  const started = await client.call<{ effects: { kind: string; role?: string; id?: string }[] }>(
    'orchestration.workerStart',
    {
      task: await task(LIVE_TICKET, `Merlin · ${LIVE_TICKET}`),
      from: lead,
      worktree: `id:${memberWorktreeId}`,
      displayName: `Merlin · ${LIVE_TICKET}`,
      agent: 'codex',
      timeoutMs: 20_000
    }
  )
  const member = started.result.effects.find(
    (effect) => effect.kind === 'terminal' && effect.role === 'agent'
  )?.id
  expect(member, 'workerStart opened no agent terminal').toBeTruthy()
  const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
  const terminal = listed.result.terminals.find((one) => one.handle === member)!
  const endpoint = await readHookEndpoint(app)
  await client.call('orchestration.send', {
    from: member,
    to: lead,
    type: 'status',
    subject: 'Started the duplicate guard',
    body: 'Reading the screens.'
  })
  await client.call('game.memberRecord', {
    worktreeId,
    terminalHandle: lead,
    member: {
      ticket: PAUSED_TICKET,
      name: `Sprocket · ${PAUSED_TICKET}`,
      runId: run.result.run.id,
      taskId: await task(PAUSED_TICKET),
      agent: 'codex',
      lastState: 'idle'
    }
  })
  // Why a hook: the fake agent reports no state, and a member with none is not listed.
  return () =>
    emitCodexHookStatus(endpoint, {
      paneKey: `${terminal.tabId}:${terminal.leafId}`,
      worktreeId: terminal.worktreeId,
      state: 'working',
      prompt: 'Read the screens'
    })
}

test.describe('Team layout duplicate guard (ORCA-1652)', () => {
  test.setTimeout(600_000)

  test('no screen shows the same action twice, a disabled twin, a repeated ticket or shell text', async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    const agent = createStdinLoggingAgent()
    const selfCheck: string[] = []
    const findings: DuplicateFinding[] = []
    const unreached: { screen: string; reason: string }[] = []
    const empty: string[] = []
    const suppressed: DuplicateFinding[] = []
    const inspected: Record<
      string,
      { controls: number; controlsByPart: Record<string, number>; unnamed: string[] }
    > = {}

    /** Opens one screen and reads it; a screen that cannot be opened is listed, not skipped. */
    // Why a part: a screen whose own part (its menu, dialog, page or Home) read nothing is not clean.
    const visit = async (
      screen: string,
      open: () => Promise<void>,
      part: string,
      roots: ScreenRoots = 'panels'
    ): Promise<void> => {
      try {
        await open()
        const scan = await scanScreen(orcaPage, screen, roots)
        findings.push(...scan.findings.filter((finding) => !allowed(finding)))
        suppressed.push(...scan.findings.filter(allowed))
        inspected[screen] = {
          controls: scan.controls,
          controlsByPart: scan.controlsByPart,
          unnamed: scan.unnamed
        }
        if (!scan.controlsByPart[part]) {
          empty.push(`${screen} (no control in its ${part})`)
        }
        if (CAPTURE) {
          const slug = screen
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
          await orcaPage.screenshot({
            animations: 'disabled',
            path: testInfo.outputPath(
              `screen-${String(Object.keys(inspected).length).padStart(2, '0')}-${slug}.png`
            )
          })
        }
      } catch (error) {
        unreached.push({ screen, reason: plain(error) })
      }
    }

    try {
      await waitForSessionReady(orcaPage)
      await installTeamSidebarSeed(electronApp)
      await writeSettings(orcaPage, {
        uiLanguage: 'en',
        orchestratorGame: { panel: { look: 'game', style: 'pixel' } },
        defaultTuiAgent: 'codex',
        agentCmdOverrides: { codex: agent.command },
        agentDefaultArgs: { codex: '' }
      })
      await ensureTerminalVisible(orcaPage)

      await visit(
        'Team view, no lead',
        async () => {
          await showTeamView(orcaPage)
          await expect(teamRows(orcaPage)).toHaveCount(0)
          // Why none: the Workspace board's one home is the Workspaces header (ORCA-1652).
          await expect(
            orcaPage.locator('[data-worktree-sidebar-root] [data-workspace-board-trigger]')
          ).toHaveCount(0)
        },
        'left'
      )

      await startLead(electronApp, orcaPage)
      const { client, lead, worktreeId } = await leadClient(electronApp, orcaPage)
      await setTeamSidebarSeed(electronApp, { agents: [], project: null })
      await visit(
        'lead Home, no members',
        async () => {
          await expect.poll(() => teamRows(orcaPage).count(), { timeout: 120_000 }).toBe(1)
          await openLeadHome(orcaPage)
          await expect(
            agentHome(orcaPage).locator('[data-agent-home-needs-you-line]')
          ).toBeVisible()
        },
        'right'
      )

      const nudgeLive = await addRealMembers(electronApp, orcaPage, client, lead, worktreeId)
      await setTeamSidebarSeed(electronApp, { agents: SMALL_TEAM, project: QUEUE })
      await visit(
        'lead Home with a question and members (left Team view beside it)',
        async () => {
          // The lead, the live member, Sprocket (paused) and the three seeded members.
          await expect
            .poll(
              async () => {
                await nudgeLive()
                return teamRows(orcaPage).count()
              },
              { timeout: 120_000 }
            )
            .toBe(6)
          await openLeadHome(orcaPage)
          await expect(
            agentHome(orcaPage).locator('[data-agent-home-needs-you-line]')
          ).toBeVisible()
          await expect(agentHome(orcaPage).locator('[data-agent-home-queue-line]')).toBeVisible()
        },
        'right'
      )
      await visit(
        'lead Home, a Team now card open',
        async () => {
          await openLeadHome(orcaPage)
          const card = agentHome(orcaPage).locator('[data-agent-home-member="seed:1141"]')
          await card.locator('[data-agent-home-row-toggle]').click()
          await expect(card.locator('[data-agent-home-row-detail]')).toBeVisible()
        },
        'right'
      )
      for (const part of ['pending', 'messages', 'answered'] as const) {
        await visit(
          `Bandeja, ${part}`,
          async () => {
            await openLeadHome(orcaPage)
            await openTeamInbox(orcaPage, part)
            if (part === 'pending') {
              await expect(teamInbox(orcaPage).getByText(QUESTION).first()).toBeVisible()
              // Why: the question's one full card is Bandeja's while it is open.
              expect(await visibleCount(orcaPage.getByText(QUESTION))).toBe(1)
            }
            if (part === 'messages') {
              const subject = orcaPage.getByText('Started the duplicate guard')
              await expect(subject.first()).toBeVisible({ timeout: 60_000 })
              expect(await visibleCount(subject), 'a message shows in one place').toBe(1)
            }
          },
          'right'
        )
      }
      await visit(
        'PRs tab',
        async () => {
          await openLeadHome(orcaPage)
          await rightSidebar(orcaPage).locator('[data-right-sidebar-tab="agent-prs"]').click()
          const queued = orcaPage.getByText('Launch E2E waits')
          await expect(queued.first()).toBeVisible()
          expect(await visibleCount(queued), 'a PR shows in one place').toBe(1)
        },
        'right'
      )
      await visit(
        'lead Home, actions menu open',
        async () => {
          await openLeadHome(orcaPage)
          await openActionsMenu(orcaPage)
        },
        'menu'
      )
      await closeActionsMenu(orcaPage).catch(() => orcaPage.keyboard.press('Escape'))

      const members: { screen: string; member: Parameters<typeof openMemberHome>[1] }[] = [
        {
          screen: 'member Home, live with its terminal and mail',
          member: { text: new RegExp(LIVE_TICKET) }
        },
        { screen: 'member Home, paused', member: { paneKey: `paused:${PAUSED_TICKET}` } },
        { screen: 'member Home, working with a PR', member: { paneKey: 'seed:1142' } },
        { screen: 'member Home, waiting on a remote host', member: { paneKey: 'seed:1141' } },
        { screen: 'member Home, done on an unknown host', member: { paneKey: 'seed:1600' } }
      ]
      for (const { screen, member } of members) {
        await visit(
          screen,
          async () => {
            await openLeadHome(orcaPage)
            await openMemberHome(orcaPage, member)
            if (screen.includes('mail')) {
              // Why: its terminal is titled Merlin; the card, row and Home must not call it otherwise.
              await expect(agentHome(orcaPage).locator('[data-agent-home-name]')).toHaveText(
                'Merlin'
              )
              await expect(
                teamView(orcaPage).locator('[data-team-sidebar-agent]', { hasText: 'Merlin' })
              ).toHaveCount(1)
              // Why wait: the member's thread reads from the lead's board after the Home mounts.
              await expect(
                agentHome(orcaPage).locator('[data-agent-home-messages-link]')
              ).toBeVisible({ timeout: 60_000 })
            }
          },
          'right'
        )
      }

      await visit(
        'Workspaces view (project rows)',
        async () => {
          await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="workspaces"]').click()
          await expect(teamView(orcaPage)).toHaveCount(0)
          // Why: the open project's lead draws as its worktree's team row; Leads must not repeat it.
          await expect(orcaPage.locator('[data-worktree-card-team-content]').first()).toBeVisible()
          await expect(
            orcaPage.locator(
              '[data-workspaces-leads] [data-team-sidebar-lead][data-current="true"]'
            ),
            'the open lead shows twice in Workspaces'
          ).toHaveCount(0)
          // The Workspace board's one home is the Workspaces header; no footer strip keeps a twin.
          await expect(
            orcaPage.locator('[data-worktree-sidebar-root] [data-workspace-board-trigger]'),
            'the Workspace board is offered more than once'
          ).toHaveCount(1)
        },
        'left'
      )
      await backToTeam(orcaPage)
      // Why: the rail screens read beside the lead Home, not the last member visited.
      await openLeadHome(orcaPage).catch((error: unknown) =>
        unreached.push({ screen: 'lead Home before the rail walk', reason: plain(error) })
      )

      const railIds = await orcaPage
        .locator('[data-team-sidebar-rail] [data-team-rail]')
        .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.teamRail ?? ''))
      for (const id of railIds) {
        const button = orcaPage.locator(`[data-team-sidebar-rail] [data-team-rail="${id}"]`)
        const opensOverlay = ['search', 'more', 'settings'].includes(id)
        // Why machines too: it is a left-panel page, so the work area stays on the terminal.
        const isBody = ['team', 'workspaces', 'machines'].includes(id)
        await visit(
          `rail: ${id}${id === 'settings' ? ' (gear menu)' : ''}`,
          async () => {
            await button.click()
            if (opensOverlay) {
              await expect(orcaPage.locator('[role="menu"], [role="dialog"]').first()).toBeVisible()
            } else if (!isBody && id !== 'dashboard') {
              await expect.poll(() => activeView(orcaPage)).not.toBe('terminal')
              // Why: the page loads lazily behind an empty fallback; its own controls mean it drew.
              await expect(
                orcaPage.locator('[data-orca-main] button:visible').first()
              ).toBeVisible()
            }
            // Why poll the count: lazy pages fill in after their first paint.
            let last = -1
            await expect
              .poll(async () => {
                const now = await orcaPage.locator('button:visible').count()
                const settled = now === last
                last = now
                return settled
              })
              .toBe(true)
          },
          // Why 'page': a lazy page is blank until it loads, and the status bar's buttons read as 'window'.
          id === 'search' ? 'dialog' : opensOverlay ? 'menu' : isBody ? 'left' : 'page',
          opensOverlay || isBody ? 'panels' : 'window'
        )
        if (id === 'dashboard') {
          await button.click().catch(() => undefined)
        }
        await backToTeam(orcaPage).catch((error: unknown) =>
          unreached.push({ screen: `back from rail: ${id}`, reason: plain(error) })
        )
      }

      await visit(
        'tab strip + menu',
        async () => {
          await orcaPage.getByRole('button', { name: 'New tab' }).first().click()
          await expect(orcaPage.getByRole('menu').first()).toBeVisible()
        },
        'menu',
        'tab strip'
      )
      await orcaPage.keyboard.press('Escape')
      selfCheck.push(...(await guardSelfCheck(orcaPage)))
    } finally {
      agent.dispose()
    }

    const record = { findings, unreached, empty, selfCheck, suppressed, inspected }
    const path = testInfo.outputPath('duplicate-guard-findings.json')
    writeFileSync(path, JSON.stringify(record, null, 2))
    await testInfo.attach('duplicate-guard-findings', { path, contentType: 'application/json' })
    expect({ findings, unreached, empty, selfCheck }).toEqual({
      findings: [],
      unreached: [],
      empty: [],
      selfCheck: [
        'disabled with an enabled twin',
        'raw command shown',
        'same action twice',
        'ticket id repeated'
      ]
    })
  })
})
