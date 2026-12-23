import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import {
  createRuntimeDesktopPairingOffer,
  launchPairedElectronClient,
  type PairedElectronClient
} from './helpers/paired-electron-client'
import { setTheme, setWindowWidth, THEMES } from './helpers/settings-window'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

// ORCA-1809: the lead's choice at its compaction limit, Automatic or Ask me, in project Settings.

const WIDTHS = [1440, 390] as const

const savedProjects = (page: Page) =>
  page.evaluate(async () => (await window.api.settings.get()).orchestratorGameProjects)

/** What a paired window reads from the host for its workspace, as its Team panel does. */
const pairedFreshLeadOf = (paired: PairedElectronClient, worktreeId: string) =>
  paired.page.evaluate(
    async ({ environmentId, worktreeId: id }) => {
      const response = await window.api.runtimeEnvironments.call({
        selector: environmentId,
        method: 'game.state',
        params: { worktreeId: id },
        timeoutMs: 15_000
      })
      return response.ok
        ? ((response.result as OrchestratorGameState).lead?.freshLeadAtLimit ?? 'unset')
        : `error: ${JSON.stringify(response)}`
    },
    { environmentId: paired.environmentId, worktreeId }
  )

test('the lead row picks Automatic or Ask me at the compaction limit, and game state reads it back here and from a paired window', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  let paired: PairedElectronClient | null = null
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    const repoId = await orcaPage.evaluate(() => window.__store!.getState().repos[0]?.id ?? null)
    expect(repoId, 'the harness seeds one repo').not.toBeNull()
    const hostUserData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const host = new RuntimeClient(hostUserData, 30_000, null, null)
    // Why game.state with the worktree: `orca game state --json` sends the same read from a pane there.
    const freshLeadOf = async (): Promise<string> =>
      (await host.call<OrchestratorGameState>('game.state', { worktreeId })).result.lead
        ?.freshLeadAtLimit ?? 'unset'

    await orcaPage.evaluate((id) => {
      const state = window.__store!.getState()
      state.setSettingsSearchQuery('')
      state.openSettingsTarget({ pane: 'repo', repoId: id })
      state.openSettingsPage()
    }, repoId)
    const lead = orcaPage.locator('[data-slot="game-lead-settings"]')
    const atLimit = lead.getByRole('radiogroup', { name: 'At the compaction limit' })
    await expect(atLimit).toBeVisible({ timeout: 15_000 })
    // Why two levels up: the radiogroup sits in the row's control slot, beside its description.
    const row = atLimit.locator('xpath=../..')
    const reset = row.locator('[data-slot="game-row-source"] button')
    await expect(atLimit.getByRole('radio', { name: 'Ask me' })).toBeChecked()
    await expect(row).toContainText('Ask me · default')
    await expect(lead).toContainText('3 · default')
    await expect(reset).toHaveCount(0)
    expect(await freshLeadOf()).toBe('unset')

    const shoot = async (state: 'ask-me' | 'automatic') => {
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        for (const width of WIDTHS) {
          await setWindowWidth(electronApp, orcaPage, width)
          // Why: the choice must never be wider than the section it sits in.
          const overflow = await lead.evaluate((section) => {
            const right = section.getBoundingClientRect().right
            return Array.from(section.querySelectorAll('[role="radiogroup"], input'))
              .map((element) => element.getBoundingClientRect().right - right)
              .filter((excess) => excess > 0.5)
          })
          expect(overflow, `a lead control overflows its section at ${width}px`).toEqual([])
          await atLimit.evaluate((element) => element.scrollIntoView({ block: 'center' }))
          await orcaPage.screenshot({
            path: testInfo.outputPath(`fresh-lead-${state}-${theme}-${width}.png`)
          })
        }
      }
      await setWindowWidth(electronApp, orcaPage, 1440)
    }

    await shoot('ask-me')
    await atLimit.getByRole('radio', { name: 'Automatic' }).click()
    await expect
      .poll(() => savedProjects(orcaPage))
      .toEqual({ [repoId as string]: { orchestrator: { freshLeadAtLimit: 'auto' } } })
    await expect(atLimit.getByRole('radio', { name: 'Automatic' })).toBeChecked()
    await expect(row).toContainText('Automatic · this machine')
    await expect(reset).toHaveText('Reset to Ask me (default)')
    await expect.poll(freshLeadOf).toBe('auto')
    await shoot('automatic')

    // A paired window reads the host's choice for the host's workspace.
    paired = await launchPairedElectronClient(
      await createRuntimeDesktopPairingOffer(orcaPage),
      testInfo,
      'Fresh lead setting'
    )
    await expect
      .poll(() => pairedFreshLeadOf(paired!, worktreeId), { timeout: 60_000 })
      .toBe('auto')

    // Why cleared: picking the inherited Ask me drops the override instead of storing a copy.
    await atLimit.getByRole('radio', { name: 'Ask me' }).click()
    await expect.poll(() => savedProjects(orcaPage)).toEqual({})
    await expect(reset).toHaveCount(0)
    await expect.poll(freshLeadOf).toBe('unset')
    await expect.poll(() => pairedFreshLeadOf(paired!, worktreeId)).toBe('unset')
  } finally {
    await paired?.dispose()
  }
})
