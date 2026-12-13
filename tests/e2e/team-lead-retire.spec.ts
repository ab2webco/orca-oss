/**
 * ORCA-1479: a lead Orca cannot see running offers Retire on its card, and a kept lead offers Retire
 * beside Reopen team in the + menu. Both ask first, and the host's game.leadRetire does the work.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { openLeadHome } from './helpers/agent-home'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>

/** Marks every lead game.leads lists as unproven, as a host reads a pane over a down SSH relay. */
async function withUnprovenLeads(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, RuntimeCall> })
      ._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = (await real(event, args)) as { result?: { leads?: object[] } }
      if (args.method === 'game.leads' && response?.result?.leads) {
        response.result.leads = response.result.leads.map((one) => ({ ...one, unproven: true }))
      }
      return response
    })
  })
}

async function openMenu(page: Page): Promise<ReturnType<Page['getByRole']>> {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  const menu = page.getByRole('menu').first()
  // Why a retry: a settings write re-renders the tab bar, and a click in that frame can miss.
  await expect(async () => {
    const anchor = menu.getByRole('menuitem', { name: 'Agent settings…' })
    if (!(await anchor.isVisible())) {
      await page.getByRole('button', { name: 'New tab' }).first().click()
    }
    await expect(anchor).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  return menu
}

test('a gone lead retires from its card and a kept lead from the + menu, after asking', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en', theme: 'dark' })
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  // Why a foreground process: a lead pane back at its shell is not listed at all.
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
        label: 'Alfred'
      })
      return registered.result.registered
    })
    .toBe(true)
  await withUnprovenLeads(electronApp)

  // The lead's Home: Retire shows only for the unproven lead, asks first, and fits every width.
  const panel = await openLeadHome(orcaPage, { timeout: 60_000 })
  const card = panel.locator('[data-agent-home-header]')
  // Why the Home, not the header: Retire is its own line under the header, kept when the menu is gone.
  const row = panel.locator('[data-team-lead-retire]')
  await expect(row).toContainText('Orca cannot see this lead running. Retire it if it is gone.', {
    timeout: 60_000
  })
  await row.getByRole('button', { name: 'Retire' }).click()
  // Why any name: the card shows the configured Lead name, which defaults to "Lead".
  await expect(row).toContainText(
    /^Retire .+\? Orca forgets it and its kept conversation; its members stay\./
  )
  // Why read once: the window caps the panel, and the max is what that cap leaves.
  const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
  for (const [label, width] of [
    ['min', 220],
    ['default', defaultWidth],
    ['max', 4000]
  ] as const) {
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    await expect(row.locator('[data-team-lead-retire-confirm]')).toBeVisible()
    const fit = await row.evaluate((node) => {
      const cardBox = node.closest('[data-agent-home]')!.getBoundingClientRect()
      const buttons = [...node.querySelectorAll('button')].map((one) => one.getBoundingClientRect())
      return {
        overflow: node.scrollWidth - node.clientWidth,
        inside: buttons.every((one) => one.left >= cardBox.left && one.right <= cardBox.right + 0.5)
      }
    })
    expect(fit.overflow, `${label}: the confirmation scrolls sideways`).toBeLessThanOrEqual(0)
    expect(fit.inside, `${label}: a button sits outside the Home`).toBe(true)
    await panel.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`lead-retire-confirm-${label}.png`)
    })
  }
  // Why back to the default: at the max the panel covers the tab bar's + used below.
  await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), defaultWidth)
  await row.getByRole('button', { name: 'Cancel' }).click()
  await expect(row.locator('[data-team-lead-retire-confirm]')).toHaveCount(0)
  await row.getByRole('button', { name: 'Retire' }).click()
  await row.locator('[data-team-lead-retire-confirm]').click()
  // Why the host's own list: the retire ran there, so game.leads no longer names the lead.
  await expect
    .poll(async () => (await client.call<{ leads: unknown[] }>('game.leads')).result.leads.length)
    .toBe(0)
  await expect(card).toHaveCount(0, { timeout: 60_000 })

  // The + menu: a kept lead conversation offers Retire beside Reopen team.
  const place = await orcaPage.evaluate((id) => {
    const state = window.__store!.getState()
    const repoId = state.getKnownWorktreeById(id)?.repoId
    const repo = state.repos.find((candidate) => candidate.id === repoId)
    return repo ? { connectionId: repo.connectionId ?? null, path: repo.path } : null
  }, worktreeId)
  expect(place).not.toBeNull()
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
  const menu = await openMenu(orcaPage)
  await expect(menu.getByRole('menuitem', { name: /Reopen team/ })).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Retire saved lead…' }).click()
  await expect(
    menu.getByText('Retire the saved lead? Orca forgets its conversation.')
  ).toBeVisible()
  await menu.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('new-tab-retire-confirm.png')
  })
  await menu.getByRole('menuitem', { name: 'Retire', exact: true }).click()
  await expect(orcaPage.getByText('Saved lead retired')).toBeVisible()
  const after = await openMenu(orcaPage)
  await expect(after.getByRole('menuitem', { name: /Reopen team/ })).toHaveCount(0)
  await after.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('new-tab-after-retire.png')
  })
})
