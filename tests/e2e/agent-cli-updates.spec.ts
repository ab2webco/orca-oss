/**
 * ORCA-1730 PR 3: upstream 1.4.309's Agent CLI updates. The host check runs for real over the runtime
 * RPC (before this port no host answered it). The reminder card is seeded with one update, because
 * the E2E host has no outdated CLI to find; unit tests cover the check, run and auto-update logic.
 */
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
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

const TOAST_AGENTS = ['codex', 'claude', 'grok'] as const
type ToastRun =
  | { phase: 'queued' | 'running' }
  | { phase: 'failed'; output: string; finishedAt: number }

/** Writes the local host's rows: each listed agent keeps its update, with its run when given. */
function seedToastRows(page: Page, rows: Partial<Record<string, ToastRun | null>>): Promise<void> {
  return page.evaluate(
    ({ rows, agents }) => {
      const kept = agents.filter((agent) => agent in rows)
      window.__store!.setState({
        agentCliUpdates: new Map([
          [
            '',
            {
              updates: kept.map((agent) => ({
                agent,
                installedVersion: '1.0.0',
                latestVersion: '1.1.0',
                command: `${agent} update`,
                runnable: true
              })),
              runs: Object.fromEntries(
                kept.flatMap((agent) => (rows[agent] ? [[agent, rows[agent]]] : []))
              )
            }
          ]
        ])
      } as never)
    },
    { rows, agents: [...TOAST_AGENTS] }
  )
}

async function setWindowWidth(
  electronApp: ElectronApplication,
  page: Page,
  width: number
): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }, size) => {
    const window_ = BrowserWindow.getAllWindows()[0]
    window_?.setMinimumSize(320, 400)
    window_?.setSize(size, 900)
  }, width)
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
}

/** ORCA-1804: the toast sits in the bottom-right notice slot, its corner close button whole. */
async function expectToastInCorner(page: Page, label: string, hasClose: boolean): Promise<void> {
  const card = page.getByRole('complementary', { name: 'Agent CLI updates' })
  await expect(card).toBeVisible()
  // The enter animation slides the card in; measure where it comes to rest.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((animation) =>
              (animation as CSSAnimation).animationName?.startsWith('update-card-')
            ).length
      )
    )
    .toBe(0)
  const geometry = await card.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const close = element.querySelector('[data-close-button]')?.getBoundingClientRect() ?? null
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      card: { left: box.left, right: box.right, bottom: box.bottom, width: box.width },
      close: close && { left: close.left, top: close.top, right: close.right, bottom: close.bottom }
    }
  })
  const { viewport, card: box, close } = geometry
  const expectedWidth = viewport.width < 480 ? viewport.width - 32 : 360
  expect.soft(Math.round(box.width), `${label}: width`).toBe(expectedWidth)
  expect.soft(Math.round(viewport.width - box.right), `${label}: right inset`).toBe(16)
  expect.soft(Math.round(viewport.height - box.bottom), `${label}: above the status bar`).toBe(40)
  if (hasClose) {
    expect(close, `${label}: close button`).not.toBeNull()
    expect.soft(close!.left, `${label}: close clipped on the left`).toBeGreaterThanOrEqual(0)
    expect.soft(close!.top, `${label}: close clipped on top`).toBeGreaterThanOrEqual(0)
    const centerX = (close!.left + close!.right) / 2
    expect
      .soft(centerX >= box.left && centerX <= box.right, `${label}: close off the card`)
      .toBe(true)
  }
}

test('the CLI update toast sits in the bottom-right corner while updating, failed and done', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentCliUpdateMode: 'remind', checkAgentCliUpdates: true })
  // No real check or update runs on the runner: the spec drives each run phase through the store.
  await orcaPage.evaluate(() =>
    window.__store!.setState({
      checkAgentCliUpdates: async () => undefined,
      runAgentCliUpdate: async () => true
    } as never)
  )
  const card = orcaPage.getByRole('complementary', { name: 'Agent CLI updates' })
  for (const theme of THEMES) {
    await setTheme(orcaPage, theme)
    for (const width of [420, 1440]) {
      await setWindowWidth(electronApp, orcaPage, width)
      // A fresh card: the previous round's close remembered these releases for a day.
      await orcaPage.evaluate(() => {
        window.localStorage.removeItem('orca.agentCliUpdateCard.v1')
        window.__store!.setState({ agentCliUpdates: new Map() } as never)
      })
      await expect(card).toHaveCount(0)
      await seedToastRows(orcaPage, { codex: null, claude: null, grok: null })
      await card.getByRole('button', { name: 'Update 3' }).click()
      await seedToastRows(orcaPage, {
        codex: { phase: 'running' },
        claude: { phase: 'queued' },
        grok: { phase: 'queued' }
      })
      await expect(card.getByText('Updating 1 of 3 CLIs')).toBeAttached()
      for (const [view, rows, text, hasClose] of [
        ['updating', null, null, true],
        [
          'failed',
          { codex: { phase: 'failed', output: 'npm ERR! code EACCES', finishedAt: Date.now() } },
          '1 update failed',
          true
        ],
        ['done', {}, '3 CLIs updated', false]
      ] as const) {
        if (rows) {
          await seedToastRows(orcaPage, rows)
          await expect(card.getByText(text!)).toBeAttached()
        }
        const label = `${view}-${theme}-${width}`
        await expectToastInCorner(orcaPage, label, hasClose)
        await orcaPage.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`agent-cli-update-toast-${label}.png`)
        })
      }
      // Done leaves on its own after 3 s.
      await expect(card).toHaveCount(0, { timeout: 10_000 })
    }
  }
})
