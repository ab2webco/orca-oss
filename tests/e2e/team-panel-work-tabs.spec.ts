import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { setTheme, THEMES, WIDTHS } from './helpers/settings-window'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'
import { writeSettings } from './helpers/settings-write'
import {
  actionsMenuTrigger,
  agentHome,
  openActionsMenu,
  openLeadHome,
  openTeamHosts,
  openTeamPrs,
  showTeamView
} from './helpers/agent-home'
import { closeSettingsPage } from './helpers/ssh-config-host-picker'

const GB = 1024 ** 3
const HOUR_MS = 3_600_000
const LANGUAGES = ['en', 'es'] as const
// Why: the full capture matrix outruns the CI test budget; ORCA_CAPTURE_EVIDENCE=1 runs it locally.
const CAPTURE_EVIDENCE = process.env.ORCA_CAPTURE_EVIDENCE === '1'
// Why 390 on the way: a jump from 1440 straight to 320 can leave the selected tab in view by chance.
const CHECK_WIDTHS = CAPTURE_EVIDENCE ? WIDTHS : ([1440, 390, 320] as const)
const CHECK_THEMES = CAPTURE_EVIDENCE ? THEMES : (['dark'] as const)

type Language = (typeof LANGUAGES)[number]
type SceneName = 'full' | 'empty' | 'error' | 'limited' | 'unavailable'
/** What the panel's `game.state` reads get on top of the real answer. */
type Scene = { set: Record<string, unknown>; remove: string[] }

const COPY = {
  en: {
    notRegistered: 'Not registered',
    refused: 'Refused',
    queueTitle: 'Merge queue · 16',
    fromTicket: 'Start from a ticket'
  },
  es: {
    notRegistered: 'Sin registrar',
    refused: 'Rechazada',
    queueTitle: 'Cola de merge · 16',
    fromTicket: 'Empezar desde un ticket'
  }
} as const

// Why koombea: its orca-oss is a partial clone, which never gets a remote identity (ORCA-1250).
const KOOMBEA_REFUSAL =
  "orca-oss on koombea has no remote identity yet, so Orca cannot tell whether it is orca-oss's clone. See ORCA-1250."
const CONTABO_REFUSAL =
  "orca-oss on orca-contabo names github.com/stablyai/orca, the upstream every fork of it shares, so Orca cannot tell it is orca-oss's clone. If it is, list github.com/stablyai/orca in orchestratorGame.orchestrator.memberRepos."

const pull = (number: number, title: string, over: Record<string, unknown>) => ({
  id: `#${number}`,
  title,
  url: `https://github.com/o/r/pull/${number}`,
  ...over
})

const machine = (cores: number, total: number, free: number, load: number) => ({
  status: 'ok',
  cpuCoreCount: cores,
  totalMemory: total * GB,
  availableMemory: free * GB,
  loadAverage1m: load
})

const NO_WORK = {
  reviews: { provider: 'github', total: 0, url: null, items: [] },
  todo: { provider: 'plane', total: 0, url: null, items: [] },
  queue: { provider: 'github', entries: [] }
}

const scenes = (now: number): Record<SceneName, Scene> => ({
  full: {
    remove: [],
    set: {
      project: {
        reviews: {
          provider: 'github',
          total: 12,
          url: 'https://github.com/o/r/pulls',
          actionId: 'action-0',
          items: [
            pull(924, 'Keep the reflow column when the panel is resized', { status: 'pending' }),
            pull(917, 'Release notes for the lab channel', { status: 'success' }),
            pull(915, 'Launch E2E waits for the first signal', { status: 'failure' }),
            pull(903, 'Move the worktree cache out of the store', {
              status: 'success',
              reviewBlock: 'conflict'
            }),
            pull(899, 'Draft of the arcade credit', { status: 'none', reviewBlock: 'draft' })
          ]
        },
        queue: {
          provider: 'github',
          entries: [
            {
              id: '#951',
              title: 'Launch E2E waits for the first signal',
              url: 'https://github.com/o/r/pull/951',
              position: 1,
              state: 'checks',
              since: now - 0.2 * HOUR_MS
            },
            {
              id: '#953',
              title: 'Panel rows in the project game section',
              url: 'https://github.com/o/r/pull/953',
              position: 2,
              state: 'waiting',
              since: now - 2.5 * HOUR_MS
            },
            {
              id: '#954',
              title: 'Open the Settings section from the gear',
              url: 'https://github.com/o/r/pull/954',
              position: 3,
              state: 'failed',
              since: now - 0.5 * HOUR_MS
            },
            // Why so many: the last row must reach the floating trigger's corner at 900 px tall.
            ...Array.from({ length: 13 }, (_, index) => ({
              id: `#${960 + index}`,
              title: `Queued pull request ${index + 1}`,
              url: `https://github.com/o/r/pull/${960 + index}`,
              position: 4 + index,
              state: 'waiting',
              since: now - (index + 1) * 0.1 * HOUR_MS
            }))
          ]
        }
      },
      actions: [{ id: 'action-0', label: 'Review', prompt: 'Review my open pull requests' }],
      hostCapacity: [
        { host: 'local', running: 2, cap: 4, ...machine(14, 36, 21.4, 3.2) },
        { host: 'm1', running: 1, cap: 2, ...machine(8, 16, 2.1, 5) },
        { host: 'imac', running: 0, cap: 2, status: 'unreachable' },
        // ORCA-1207: the QA's hosts that read "Free" though `game launch --on` refuses them.
        {
          host: 'mini',
          running: 0,
          cap: 4,
          ...machine(8, 32, 28, 1),
          launch: { kind: 'unregistered', project: 'orca-oss', reason: 'not on mini' }
        },
        {
          host: 'koombea',
          running: 0,
          cap: 4,
          ...machine(8, 32, 28, 1),
          launch: { kind: 'refused', reason: KOOMBEA_REFUSAL }
        },
        {
          host: 'orca-contabo',
          running: 0,
          cap: 4,
          ...machine(8, 32, 28, 1),
          launch: { kind: 'refused', reason: CONTABO_REFUSAL }
        }
      ]
    }
  },
  empty: { remove: ['hostCapacity'], set: { project: NO_WORK, hosts: [] } },
  error: {
    remove: ['hostCapacity'],
    set: {
      project: { reviews: null, todo: null, queue: { provider: 'github', entries: null } },
      hosts: []
    }
  },
  // Why GitHub's own budget: the one read that names the provider and says a retry cannot help yet.
  limited: {
    remove: ['hostCapacity'],
    set: {
      project: { reviews: null, todo: null, reviewsFailedOn: 'github' },
      hosts: [],
      githubBudget: {
        graphql: { limit: 5000, remaining: 0, resetAt: Math.floor(now / 1000) + 720, orcaCalls: 0 },
        core: { limit: 5000, remaining: 4000, resetAt: Math.floor(now / 1000) + 720, orcaCalls: 0 },
        top: [],
        low: true
      }
    }
  },
  unavailable: { remove: ['project', 'hostCapacity', 'localHost', 'hosts', 'actions'], set: {} }
})

type RigGlobal = typeof globalThis & {
  __teamScene?: Scene
  /** game.state reads that asked for fresh lists (Retry now). */
  __teamFreshReads?: number
  __teamGate?: Promise<void> | null
  __teamOpenGate?: () => void
}
type RuntimeCall = (event: unknown, args: { method: string }) => Promise<{ result?: object }>

/** Serves the panel's `game.state` through the real handler with the scene laid over its answer. */
async function wrapGameState(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ ipcMain }) => {
    const rig = globalThis as RigGlobal
    rig.__teamGate = new Promise<void>((resolve) => {
      rig.__teamOpenGate = resolve
    })
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, RuntimeCall>
    }
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string; params?: unknown }) => {
      if (args.method !== 'game.state') {
        return real(event, args)
      }
      if ((args.params as { fresh?: unknown } | undefined)?.fresh === true) {
        rig.__teamFreshReads = (rig.__teamFreshReads ?? 0) + 1
      }
      await rig.__teamGate
      const response = await real(event, args)
      const { set = {}, remove = [] } = rig.__teamScene ?? {}
      const result: Record<string, unknown> = { ...response.result, ...set }
      remove.forEach((key) => delete result[key])
      return { ...response, result }
    })
  })
}

const setScene = (electronApp: ElectronApplication, scene: Scene): Promise<void> =>
  electronApp.evaluate((_, next) => {
    ;(globalThis as RigGlobal).__teamScene = next
  }, scene)

// Why through another tab: the Home re-reads on mount, far sooner than its 20 s poll.
async function rereadHome(page: Page): Promise<Locator> {
  await page.evaluate(() => window.__store!.getState().setRightSidebarTab('explorer'))
  await expect(agentHome(page)).toHaveCount(0)
  return openLeadHome(page, { timeout: 30_000 })
}

// Why through Workspaces: the left Team view re-reads when it mounts again.
async function rereadTeamView(page: Page): Promise<Locator> {
  await page.locator('[data-team-sidebar-rail] [data-team-rail="workspaces"]').click()
  return showTeamView(page)
}

async function expectNoSidewaysScroll(box: Locator, label: string): Promise<void> {
  const overflow = await box.evaluate((node) => node.scrollWidth - node.clientWidth)
  expect(overflow, `overflows sideways: ${label}`).toBeLessThanOrEqual(0)
}

// A soft check, so one run names every row and width the trigger covers.
async function expectNoRowUnderTrigger(home: Locator, label: string): Promise<void> {
  const covered = await home.evaluate((node) => {
    const trigger = document
      .querySelector('[data-floating-terminal-toggle]')!
      .getBoundingClientRect()
    return [...node.querySelectorAll(':is(a, button)')]
      .filter((row) => {
        const box = row.getBoundingClientRect()
        return (
          box.left < trigger.right &&
          box.right > trigger.left &&
          box.top < trigger.bottom &&
          box.bottom > trigger.top
        )
      })
      .map((row) => row.textContent)
  })
  expect.soft(covered, `under the floating trigger: ${label}`).toEqual([])
}

// Why two frames: a check read right after a resize can still see the wider layout.
const settleLayout = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  )

// The lead Home and Team hosts read a real lead's `game.state` with provider data laid over it:
// nothing is seeded into the Home's own model, and a press has to reach the lead pane's process.
test('the merge queue, the Team hosts board, To Do and Actions draw every state and reach the lead', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  // Why longer to capture: evidence mode walks every width and theme, 8x the checked set.
  test.setTimeout(CAPTURE_EVIDENCE ? 2_400_000 : 900_000)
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
    await client.call('terminal.send', { terminal: lead, text: agent.command, enter: true })
    // Why gated before the lead exists: a team the sidebar read first reopens instead of the loader (ORCA-1199).
    const all = scenes(Date.now())
    await wrapGameState(electronApp)
    await setScene(electronApp, all.full)
    await expect
      .poll(async () => {
        const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
          terminalHandle: lead,
          project: 'e2e',
          label: 'Alfred'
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

    // Why: waited before opening, whose gated read's 15 s timeout would end loading; another feature's first-run hint would sit on the first captures at narrow widths.
    await expect(orcaPage.getByText('Workspace board moved to the bottom bar').first()).toBeHidden({
      timeout: 15_000
    })

    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(true))

    // Loading holds the read; it has no words, so one language says all of it.
    const loading = (await showTeamView(orcaPage)).locator('[data-team-sidebar-loading]')
    await expect(loading).toBeVisible({ timeout: 30_000 })
    for (const width of CHECK_WIDTHS) {
      await orcaPage.setViewportSize({ width, height: 900 })
      for (const theme of CHECK_THEMES) {
        await setTheme(orcaPage, theme)
        // Why: a fresh read per capture keeps each one inside the 15 s request timeout.
        const left = await rereadTeamView(orcaPage)
        await expect(loading).toBeVisible()
        if (CAPTURE_EVIDENCE) {
          await left.screenshot({
            animations: 'disabled',
            path: testInfo.outputPath(`loading-${width}-${theme}.png`)
          })
        }
      }
    }
    await electronApp.evaluate(() => (globalThis as RigGlobal).__teamOpenGate?.())

    // The Machines tab's board lives in Settings › Team hosts (ORCA-1652).
    const expectHosts = async (language: Language): Promise<void> => {
      const words = COPY[language]
      const hosts = await openTeamHosts(orcaPage)
      const mini = hosts.locator('[data-team-machine="mini"]')
      await expect(mini).toContainText(words.notRegistered, { timeout: 30_000 })
      await expect(mini.locator('[data-team-machine-launch="unregistered"]')).toBeVisible()
      await expect(
        hosts.locator('[data-team-machine="koombea"] [data-team-machine-launch="refused"]')
      ).toHaveText(KOOMBEA_REFUSAL)
      const contabo = hosts.locator('[data-team-machine="orca-contabo"]')
      await expect(contabo).toContainText(words.refused)
      await expect(contabo.locator('[data-team-machine-launch="refused"]')).toHaveText(
        CONTABO_REFUSAL
      )
      for (const width of CHECK_WIDTHS) {
        await orcaPage.setViewportSize({ width, height: 900 })
        for (const theme of CHECK_THEMES) {
          await setTheme(orcaPage, theme)
          await settleLayout(orcaPage)
          await expectNoSidewaysScroll(hosts, `hosts ${width} ${theme} ${language}`)
          if (CAPTURE_EVIDENCE) {
            await hosts.screenshot({
              animations: 'disabled',
              path: testInfo.outputPath(`hosts-${language}-${width}-${theme}.png`)
            })
          }
        }
      }
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
      await closeSettingsPage(orcaPage)
    }

    for (const language of LANGUAGES) {
      await writeSettings(orcaPage, { uiLanguage: language })
      for (const name of ['full', 'empty', 'error', 'limited', 'unavailable'] as const) {
        await setScene(electronApp, all[name])
        await orcaPage.setViewportSize({ width: 1440, height: 900 })
        let home = await rereadHome(orcaPage)
        // The merge queue is the PRs tab's; the lead Home keeps one line that opens it (ORCA-1652).
        const queueLine = home.locator('[data-agent-home-queue-line]')
        await (name === 'full'
          ? expect(queueLine).toBeVisible({ timeout: 30_000 })
          : expect(queueLine).toHaveCount(0, { timeout: 30_000 }))
        const queueTitle = (await openTeamPrs(orcaPage)).locator('[data-team-queue-title]')
        await (name === 'full'
          ? expect(queueTitle).toHaveText(COPY[language].queueTitle, { timeout: 30_000 })
          : expect(queueTitle).toHaveCount(0, { timeout: 30_000 }))
        home = await openLeadHome(orcaPage)
        if (name === 'full') {
          await expectHosts(language)
          await rereadHome(orcaPage)
        }
        // Why: the pointer stays on what it pressed, and draws its hover once narrow.
        await orcaPage.mouse.move(0, 0)
        for (const width of CHECK_WIDTHS) {
          await orcaPage.setViewportSize({ width, height: 900 })
          for (const theme of CHECK_THEMES) {
            await setTheme(orcaPage, theme)
            await home.evaluate((node) => {
              node.scrollTop = node.scrollHeight
            })
            await settleLayout(orcaPage)
            const label = `${name} ${width} ${theme} ${language}`
            await expectNoSidewaysScroll(home, label)
            await expectNoRowUnderTrigger(home, label)
            if (!CAPTURE_EVIDENCE) {
              continue
            }
            if (name === 'full') {
              await orcaPage.screenshot({
                animations: 'disabled',
                path: testInfo.outputPath(`window-home-${language}-${width}-${theme}.png`)
              })
            }
            await home.screenshot({
              animations: 'disabled',
              path: testInfo.outputPath(`${name}-home-${language}-${width}-${theme}.png`)
            })
          }
        }
      }
    }

    // A press has to reach the process in the lead pane, not only the terminal's echo.
    await setScene(electronApp, all.full)
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    const home = await rereadHome(orcaPage)
    // The project's actions are the lead header's menu rows (ORCA-1652).
    await expect(actionsMenuTrigger(orcaPage)).toBeVisible({ timeout: 30_000 })
    const menu = await openActionsMenu(orcaPage)
    const review = menu.getByRole('menuitem', { name: /^Review/ })
    await expect(review).toBeVisible()
    await review.click()
    // The run line under the header replaced the sent toast (ORCA-1652 contract).
    await expect(home.locator('[data-agent-home-actions] [data-team-action-running]')).toBeVisible()
    await expect.poll(() => agent.readStdin()).toContain('Review my open pull requests')

    // V28's only Tasks surface: the lead Home's empty Members opens Orca's Tasks view.
    await setScene(electronApp, all.empty)
    await rereadHome(orcaPage)
    if (CAPTURE_EVIDENCE) {
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath('empty-team-window.png')
      })
    }
    await home
      .locator('[data-agent-home-empty="members"]')
      .getByRole('button', { name: COPY.es.fromTicket })
      .click()
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeView))
      .toBe('tasks')
  } finally {
    agent.dispose()
  }
})
