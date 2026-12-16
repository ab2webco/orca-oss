import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import type { TuiAgent } from '../../src/shared/tui-agent'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { THEMES, WIDTHS, setTheme, setWindowWidth } from './helpers/settings-window'

// ORCA-698: Agent Teams hid on a Mac that never ran Settings > Install CLI, although its panes reach
// this app's own launcher; and when it is hidden for a reason the user can fix, Settings says which.
const TEAMS_LABEL = 'Claude Agent Teams'

function writeExecutable(path: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, '#!/bin/sh\nexit 0\n', 'utf8')
  chmodSync(path, 0o755)
}

async function openAgentsPane(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window.__store!.getState()
    state.setSettingsSearchQuery('')
    state.openSettingsTarget({ pane: 'agents', repoId: null })
    state.openSettingsPage()
  })
  await expect(page.getByRole('heading', { name: 'Default agent', exact: true })).toBeVisible({
    timeout: 15_000
  })
}

async function setDetectedAgents(page: Page, ids: TuiAgent[]): Promise<void> {
  await page.evaluate((next) => window.__store!.setState({ detectedAgentIds: next }), ids)
}

async function detectAgents(page: Page): Promise<string[]> {
  return page.evaluate(() => window.api.preflight.detectAgents())
}

/** Clipped to the target once it stops moving; `margin` stays 0 where the terminal prompt sits behind. */
async function captureAround(
  page: Page,
  target: Locator,
  path: string,
  margin = 16
): Promise<void> {
  // Why: an opening menu zooms in, so its box is smaller until the animation ends.
  await expect
    .poll(() => target.evaluate((element) => element.getAnimations({ subtree: true }).length))
    .toBe(0)
  const box = await target.boundingBox()
  expect(box, `${path}: target has no box`).not.toBeNull()
  // Why not viewportSize(): Electron windows report none.
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  const x = Math.max(0, box!.x - margin)
  const y = Math.max(0, box!.y - margin)
  await page.screenshot({
    animations: 'disabled',
    path,
    clip: {
      x,
      y,
      width: Math.min(viewport.width - x, box!.width + margin * 2),
      height: Math.min(viewport.height - y, box!.height + margin * 2)
    }
  })
}

test.describe('Claude Agent Teams on a Mac with no orca on PATH', () => {
  test.skip(process.platform !== 'darwin', 'only macOS panes get this app’s own launcher on PATH')

  const fakeBin = mkdtempSync(join(tmpdir(), 'orca-698-bin-'))
  writeExecutable(join(fakeBin, 'claude'))
  // Why a bare PATH: the developer's own `orca` or `claude` must not answer for the app's launcher.
  test.use({ orcaAppExtraEnv: { PATH: `${fakeBin}:/usr/bin:/bin:/usr/sbin:/sbin` } })
  test.afterAll(() => rmSync(fakeBin, { recursive: true, force: true }))

  test('detects Agent Teams from the app’s own launcher and lists it in the new-tab menu', async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    await waitForSessionReady(orcaPage)
    const launcher = await ownDevLauncherPath(electronApp)
    rmSync(launcher, { force: true })

    const before = await detectAgents(orcaPage)
    expect(before, 'claude must come from the fake PATH').toContain('claude')
    expect(before, 'no launcher on disk: Agent Teams must stay hidden').not.toContain(
      'claude-agent-teams'
    )

    writeExecutable(launcher)
    expect(await detectAgents(orcaPage)).toContain('claude-agent-teams')

    // Why: the seeded E2E profile has no migration flag, so this load is the real old-settings import.
    const imported = await orcaPage.evaluate(() => {
      const { settings } = window.__store!.getState()
      return {
        disabled: settings?.disabledTuiAgents ?? [],
        byImport: settings?.claudeAgentTeamsDisabledByImport
      }
    })
    expect(imported).toEqual({ disabled: ['claude-agent-teams'], byImport: true })

    await openAgentsPane(orcaPage)
    const importHint = orcaPage.locator('[data-claude-agent-teams-hint="turned-off-by-import"]')
    await expect(importHint).toBeVisible({ timeout: 15_000 })
    await importHint.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await captureAround(
      orcaPage,
      importHint.locator('..'),
      testInfo.outputPath('live-import-hint-1440-light.png')
    )
    await orcaPage
      .locator('[aria-label="Claude Agent Teams availability"]')
      .getByText('Enabled', { exact: true })
      .click()
    await expect(orcaPage.locator('[data-claude-agent-teams-hint]')).toHaveCount(0)
    await expect
      .poll(() =>
        orcaPage.evaluate(
          () => window.__store!.getState().settings?.claudeAgentTeamsDisabledByImport
        )
      )
      .toBe(false)
    await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())

    await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await orcaPage.evaluate(() => window.__store!.getState().refreshDetectedAgents())
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().detectedAgentIds))
      .toContain('claude-agent-teams')

    for (const width of [1440, 1024, 768] as const) {
      for (const theme of THEMES) {
        await setWindowWidth(electronApp, orcaPage, width)
        await setTheme(orcaPage, theme)
        await orcaPage.keyboard.press('Escape')
        await expect(orcaPage.getByRole('menu')).toHaveCount(0)
        const menu = orcaPage.getByRole('menu').first()
        await expect(async () => {
          if (!(await menu.getByRole('menuitem', { name: 'Agent settings…' }).isVisible())) {
            await orcaPage.getByRole('button', { name: 'New tab' }).first().click()
          }
          await expect(menu.getByRole('menuitem', { name: TEAMS_LABEL })).toBeVisible({
            timeout: 2_000
          })
        }).toPass({ timeout: 30_000 })
        await captureAround(
          orcaPage,
          menu,
          testInfo.outputPath(`new-tab-menu-${width}-${theme}.png`),
          0
        )
      }
    }
  })
})

async function ownDevLauncherPath(app: ElectronApplication): Promise<string> {
  // Why the dev launcher: E2E runs the dev build, whose own launcher is userData/cli/bin/orca-dev.
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
  return join(userData, 'cli', 'bin', 'orca-dev')
}

test.describe('Settings → Agents says why Claude Agent Teams is missing', () => {
  test('names the old-settings import, and Claude Code when it is missing', async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    await waitForSessionReady(orcaPage)
    await openAgentsPane(orcaPage)
    await writeSettings(orcaPage, {
      disabledTuiAgents: ['claude-agent-teams'],
      claudeAgentTeamsDisabledByImport: true
    })
    await setDetectedAgents(orcaPage, ['claude', 'claude-agent-teams'])

    const importHint = orcaPage.locator('[data-claude-agent-teams-hint="turned-off-by-import"]')
    await expect(importHint).toContainText('Turned off when Orca loaded settings')
    const importRow = importHint.locator('..')
    await expect(importRow).toContainText(TEAMS_LABEL)

    for (const width of WIDTHS) {
      for (const theme of THEMES) {
        await setWindowWidth(electronApp, orcaPage, width)
        await setTheme(orcaPage, theme)
        await importRow.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        await captureAround(
          orcaPage,
          importRow,
          testInfo.outputPath(`hint-import-${width}-${theme}.png`)
        )
      }
    }

    // Why: once the user turns it back on, a later off is theirs, so the hint must not come back.
    await writeSettings(orcaPage, { disabledTuiAgents: [] })
    await writeSettings(orcaPage, { disabledTuiAgents: ['claude-agent-teams'] })
    await expect(orcaPage.locator('[data-claude-agent-teams-hint]')).toHaveCount(0)

    await writeSettings(orcaPage, { disabledTuiAgents: [] })
    await setDetectedAgents(orcaPage, ['codex'])
    const claudeHint = orcaPage.locator('[data-claude-agent-teams-hint="needs-claude"]')
    await expect(claudeHint).toContainText('Needs Claude Code')
    const claudeRow = claudeHint.locator('..')

    for (const width of WIDTHS) {
      for (const theme of THEMES) {
        await setWindowWidth(electronApp, orcaPage, width)
        await setTheme(orcaPage, theme)
        await claudeRow.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        await captureAround(
          orcaPage,
          claudeRow,
          testInfo.outputPath(`hint-needs-claude-${width}-${theme}.png`)
        )
      }
    }
  })
})
