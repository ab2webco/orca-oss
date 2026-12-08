import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import { isShellProcess } from '../../src/shared/shell-process-detection'

const SHOTS = [1440, 768, 390, 320].flatMap((width) =>
  (['dark', 'light'] as const).map((theme) => ({ width, theme }))
)

// Why: below the desktop window's 600 px minimum only the paired web client exists, and it draws no window controls.
async function hideWindowControls(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((hide) => {
    const root = document.querySelector<HTMLElement>('.app-layout')!
    root.dataset.e2eControlsWidth ??= root.style.getPropertyValue('--window-controls-width')
    root.style.setProperty('--window-controls-width', hide ? '0px' : root.dataset.e2eControlsWidth)
    for (const controls of document.querySelectorAll<HTMLElement>('.window-controls')) {
      controls.style.display = hide ? 'none' : ''
    }
  }, hidden)
}

async function captureEach(page: Page, name: string, path: (file: string) => string) {
  const notice = page.locator('[data-team-lead-notice]')
  for (const shot of SHOTS) {
    await page.setViewportSize({ width: shot.width, height: 700 })
    await hideWindowControls(page, shot.width < 600)
    // Why: below a tablet width a person collapses both sidebars to reach the terminal.
    await page.evaluate((wide) => {
      const state = window.__store!.getState()
      state.setSidebarOpen(wide)
      state.setRightSidebarOpen(wide)
    }, shot.width >= 768)
    await writeSettings(page, { theme: shot.theme })
    await expect(notice).toBeVisible()
    const box = await notice.boundingBox()
    expect(box, `${shot.width}px: the notice has no box`).not.toBeNull()
    expect(
      box!.x + box!.width,
      `${shot.width}px: the notice runs past the window`
    ).toBeLessThanOrEqual(shot.width)
    for (const button of await notice.getByRole('button').all()) {
      const one = await button.boundingBox()
      expect(
        one!.x + one!.width,
        `${shot.width}px: a notice button is cut off`
      ).toBeLessThanOrEqual(box!.x + box!.width)
    }
    for (const label of await notice.locator('[data-team-lead-notice-label]').all()) {
      const fit = await label.evaluate((el) => {
        const button = el.closest('button')!
        return {
          text: el.textContent ?? '',
          label: el.scrollWidth <= el.clientWidth,
          button: button.scrollWidth <= button.clientWidth
        }
      })
      expect(fit, `${shot.width}px: the action label "${fit.text}" is cut`).toEqual({
        text: fit.text,
        label: true,
        button: true
      })
    }
    await page.screenshot({
      animations: 'disabled',
      path: path(`team-lead-notice-${name}-${shot.width}-${shot.theme}.png`)
    })
  }
  await hideWindowControls(page, false)
  await page.setViewportSize({ width: 1440, height: 700 })
}

// ORCA-717: Claude started by hand in a project with a team points at its lead, not a second team.
test('a plain Claude tab in a project with a team offers its lead', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  const shotPath = (file: string): string => testInfo.outputPath(file)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const leadPane = await waitForActivePaneHookDescriptor(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })

  const plainTabId = await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    const tab = state.createTab(id)
    state.updateTabTitle(tab.id, 'Claude Code')
    return tab.id
  }, worktreeId)
  await waitForActivePanePtyId(orcaPage)
  const plainPane = await waitForActivePaneHookDescriptor(orcaPage)
  expect(plainPane.paneKey.startsWith(`${plainTabId}:`)).toBe(true)
  const notice = orcaPage.locator(
    `[data-terminal-overlay-tab-id="${plainTabId}"] [data-team-lead-notice]`
  )
  // Why a status write: it is how a Claude hook announces a session start in this pane.
  const startClaude = (paneKey: string) =>
    orcaPage.evaluate(
      ({ key, id }) =>
        window
          .__store!.getState()
          .setAgentStatus(
            key,
            { state: 'done', prompt: '', agentType: 'claude' },
            'Claude Code',
            undefined,
            { worktreeId: id, tabId: key.split(':')[0] }
          ),
      { key: paneKey, id: worktreeId }
    )
  const endClaude = (paneKey: string) =>
    orcaPage.evaluate((key) => window.__store!.getState().removeAgentStatus(key), paneKey)

  // No team: no notice once the reads answer.
  await startClaude(plainPane.paneKey)
  await orcaPage.waitForTimeout(3_000)
  await expect(notice).toHaveCount(0)
  await endClaude(plainPane.paneKey)

  // Lead closed with a kept conversation: Reopen team.
  const place = await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    const repoId = state.getKnownWorktreeById(id)?.repoId
    const repo = state.repos.find((candidate) => candidate.id === repoId)
    return repo ? { connectionId: repo.connectionId ?? null, path: repo.path } : null
  }, worktreeId)
  expect(place).not.toBeNull()
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const leadsDir = join(userDataDir, 'orchestrator-game-leads')
  mkdirSync(leadsDir, { recursive: true })
  const placeName = createHash('sha256')
    .update(`place:${place!.connectionId ?? 'local'}:${place!.path.replace(/[\\/]+$/, '')}`)
    .digest('hex')
    .slice(0, 32)
  writeFileSync(
    join(leadsDir, `${placeName}.lead.json`),
    JSON.stringify({ sessionId: 'e2e-kept', agentArgs: null, worktreeId, accountId: null })
  )
  await startClaude(plainPane.paneKey)
  await expect(notice).toHaveAttribute('data-team-lead-notice', 'reopen', { timeout: 20_000 })
  await expect(notice.getByRole('button', { name: 'Reopen team' })).toBeVisible()
  await captureEach(orcaPage, 'lead-closed', shotPath)
  await endClaude(plainPane.paneKey)

  // Lead live in the first tab: the notice names its tab and worktree, and Go to lead focuses it.
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: leadPane.paneKey
    })
  ).result.terminal.handle
  // Why no Ctrl-C before it: bash takes SIGINT late, so a command right behind one loses its first keys.
  const sent = (
    await client.call<{ send: { accepted: boolean; bytesWritten: number } }>('terminal.send', {
      terminal: lead,
      text: 'node -e "setInterval(() => {}, 1e9)"',
      enter: true
    })
  ).result.send
  expect(sent).toMatchObject({ accepted: true, bytesWritten: 37 })
  // Why: game.leads lists a lead only while its pane runs a non-shell process.
  await expect
    .poll(
      async () => {
        const name = (
          await client.call<{ process: { foregroundProcess: string | null } }>(
            'terminal.inspectProcess',
            { terminal: lead }
          )
        ).result.process.foregroundProcess
        if (name !== null && !isShellProcess(name)) {
          return 'running'
        }
        // Why the screen: the hidden pane draws nothing; six lines keep the typed command past a command-not-found hint.
        const screen = (
          await client.call<{ terminal: { tail: string[] } }>('terminal.read', { terminal: lead })
        ).result.terminal.tail.slice(-6)
        return `${name === null ? 'unreadable' : `shell ${name}`}, screen ${JSON.stringify(screen)}`
      },
      { message: 'the lead pane never left its shell', timeout: 15_000 }
    )
    .toBe('running')
  await expect
    .poll(
      async () =>
        (
          await client.call<{ registered: boolean }>('game.leadRegister', {
            terminalHandle: lead,
            project: 'e2e',
            label: 'Alfred'
          })
        ).result.registered
    )
    .toBe(true)
  const leadTabId = leadPane.paneKey.split(':')[0]!
  await orcaPage.evaluate(
    ({ tabId }) => window.__store!.getState().updateTabTitle(tabId, '✳ Lead'),
    { tabId: leadTabId }
  )
  const worktreeName = await orcaPage.evaluate(
    (id) => window.__store!.getState().getKnownWorktreeById(id)?.displayName ?? '',
    worktreeId
  )
  await startClaude(plainPane.paneKey)
  await expect(notice).toHaveAttribute('data-team-lead-notice', 'go-to-lead', { timeout: 20_000 })
  await expect(notice).toContainText(`Its lead is in tab “Lead” of ${worktreeName}.`)
  await captureEach(orcaPage, 'lead-live', shotPath)
  await notice.getByRole('button', { name: 'Go to lead' }).click()
  await expect
    .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeTabId))
    .toBe(leadTabId)

  // The lead's own tab never shows it.
  await startClaude(leadPane.paneKey)
  await orcaPage.waitForTimeout(3_000)
  await expect(
    orcaPage.locator(`[data-terminal-overlay-tab-id="${leadTabId}"] [data-team-lead-notice]`)
  ).toHaveCount(0)

  // Dismissed for the project: a new Claude session in the plain tab shows nothing.
  await orcaPage.evaluate((id) => window.__store!.getState().setActiveTab(id), plainTabId)
  await notice.getByRole('button', { name: 'Dismiss' }).click()
  await expect(notice).toHaveCount(0)
  await endClaude(plainPane.paneKey)
  await startClaude(plainPane.paneKey)
  await orcaPage.waitForTimeout(3_000)
  await expect(notice).toHaveCount(0)
})
