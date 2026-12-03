/**
 * ORCA-708: a network source that does not answer in time is shown from its last answer, and the
 * Team tab names it in one quiet line while Orca itself still answers.
 *
 * Real path: a fake gh that never answers stands in for a blackholed GitHub, and game.state must
 * answer inside the panel's 15 s read timeout with the review marked stale.
 * Captures: the stale sources are set on the panel's own game.state reply in main, because a hung
 * gh is killed at 30 s and backed off, so the real mark comes and goes between the 20 s polls.
 */

import { execSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { setTheme, THEMES } from './helpers/settings-window'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

// The panel's own game.state timeout (TEAM_RPC_TIMEOUT_MS): past it the panel reads a failure.
const PANEL_READ_TIMEOUT_MS = 15_000
const FORCED = ['review', 'project']
const NOTICE = {
  en: 'Showing the last known PR and CI, project PRs and tickets: the source did not answer in time.',
  es: 'Se muestra lo último conocido de PR y CI, PRs y tickets del proyecto: la fuente no respondió a tiempo.'
} as const

const fakeGhDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-stale-gh-'))
const fakeGhBody = `#!/usr/bin/env node
const args = process.argv.slice(2)
if (args[0] === '--version') {
  console.log('gh version 2.60.0 (2024-10-01)')
  process.exit(0)
}
if (args[0] === 'api' && args.join(' ').includes('rate_limit')) {
  const bucket = { limit: 5000, remaining: 5000, reset: 0 }
  console.log(JSON.stringify({ resources: { core: bucket, graphql: bucket, search: bucket } }))
  process.exit(0)
}
// Every PR, CI and list read hangs past the 4 s budget and Orca's 30 s kill, as against a GitHub
// that never answers. Why it ends at 40 s: an orphan held the Linux worker's teardown past 120 s.
setTimeout(() => process.exit(1), 40000)
`
const fakeGhPath = path.join(fakeGhDir, process.platform === 'win32' ? 'gh.cmd' : 'gh')
if (process.platform === 'win32') {
  writeFileSync(fakeGhPath, '@echo off\nnode "%~dp0\\fake-gh.js" %*\n')
  writeFileSync(path.join(fakeGhDir, 'fake-gh.js'), fakeGhBody)
} else {
  writeFileSync(fakeGhPath, fakeGhBody)
  chmodSync(fakeGhPath, 0o755)
}

test.use({ launchEnv: { PATH: `${fakeGhDir}${path.delimiter}${process.env.PATH ?? ''}` } })

// Why before the launch: a lookup with no remote caches "no forge" and "no review", and never waits again.
test.beforeAll(({ testRepoPath }) => {
  execSync('git config remote.origin.url https://github.com/acme/repo.git', { cwd: testRepoPath })
})

test.afterAll(({ testRepoPath }) => {
  rmSync(fakeGhDir, { recursive: true, force: true })
  // Why: the seeded repo is shared by the worker's later specs.
  try {
    execSync('git config --unset-all remote.origin.url', { cwd: testRepoPath })
  } catch {
    // Already unset.
  }
})

type RuntimeCallArgs = { method: string; params?: unknown }
type RuntimeCallHandler = (event: IpcMainInvokeEvent, args: RuntimeCallArgs) => Promise<unknown>
type StaleRig = { original?: RuntimeCallHandler }

// Why each read: Orca's login-shell PATH hydration puts the shell's own gh first.
async function preferFakeGh(app: ElectronApplication): Promise<void> {
  await app.evaluate(
    (_, { dir, sep }) => {
      const parts = (process.env.PATH ?? '').split(sep).filter((one) => one !== dir)
      process.env.PATH = [dir, ...parts].join(sep)
    },
    { dir: fakeGhDir, sep: path.delimiter }
  )
}

async function forceStaleSources(app: ElectronApplication, sources: string[]): Promise<void> {
  await app.evaluate(({ ipcMain }, forced) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers?: Map<string, RuntimeCallHandler> })
      ._invokeHandlers
    const original = handlers?.get('runtime:call')
    if (!original) {
      throw new Error('runtime:call has no handler to wrap')
    }
    const rig = globalThis as typeof globalThis & { __teamStaleSources?: StaleRig }
    rig.__teamStaleSources = { original }
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: RuntimeCallArgs) => {
      const reply = (await original(event, args)) as { ok?: boolean; result?: unknown }
      if (
        args.method === 'game.state' &&
        reply?.ok &&
        reply.result &&
        typeof reply.result === 'object'
      ) {
        return { ...reply, result: { ...reply.result, staleSources: forced } }
      }
      return reply
    })
  }, sources)
}

async function restoreRuntimeCall(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const rig = globalThis as typeof globalThis & { __teamStaleSources?: StaleRig }
    const original = rig.__teamStaleSources?.original
    if (original) {
      ipcMain.removeHandler('runtime:call')
      ipcMain.handle('runtime:call', original)
    }
    delete rig.__teamStaleSources
  })
}

test('a hung GitHub leaves game.state inside the panel timeout, and the Team tab names the stale sources', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  await preferFakeGh(electronApp)
  try {
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const pane = await waitForActivePaneHookDescriptor(orcaPage)
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const client = new RuntimeClient(userDataDir, 30_000, null, null)
    const lead = (
      await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: pane.paneKey
      })
    ).result.terminal.handle
    // Why a foreground process: a lead pane back at its shell is not a live lead.
    await client.call('terminal.send', {
      terminal: lead,
      text: 'node -e "setInterval(() => {}, 1e9)"',
      enter: true
    })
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
    await emitCodexHookStatus(await readHookEndpoint(electronApp), {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })

    // Real path: with every gh read hanging, each state read still answers inside the panel's timeout.
    const reads: { ms: number; stale: string[] }[] = []
    await expect
      .poll(
        async () => {
          await preferFakeGh(electronApp)
          const startedAt = Date.now()
          const state = (
            await client.call<OrchestratorGameState>('game.state', {
              worktreeId,
              terminalHandle: lead,
              paneKey: pane.paneKey
            })
          ).result
          reads.push({ ms: Date.now() - startedAt, stale: state.staleSources ?? [] })
          return state.staleSources ?? []
        },
        {
          timeout: 180_000,
          intervals: [5_000],
          message: 'game.state never marked the review stale'
        }
      )
      .toContain('review')
    testInfo.annotations.push({
      type: 'game.state reads with gh hung',
      description: JSON.stringify(reads)
    })
    expect(Math.max(...reads.map((one) => one.ms))).toBeLessThan(PANEL_READ_TIMEOUT_MS)

    await forceStaleSources(electronApp, FORCED)
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.setRightSidebarOpen(true)
      state.setRightSidebarTab('team')
    })
    const panel = orcaPage.getByTestId('team-panel')
    await expect(panel).toHaveAttribute('data-team-panel-state', 'team', { timeout: 90_000 })
    await expect(panel.locator('[data-team-card="lead"]')).toBeVisible()
    await orcaPage.mouse.move(0, 0)

    const widths = { min: 220, default: 350, max: 4000 } as const
    for (const locale of ['en', 'es'] as const) {
      await writeSettings(orcaPage, { uiLanguage: locale })
      const notice = panel.getByRole('status').filter({ hasText: NOTICE[locale] })
      await expect(notice).toBeVisible({ timeout: 40_000 })
      for (const theme of THEMES) {
        await setTheme(orcaPage, theme)
        // Why Spanish only at the minimum: its longer line is the one that could be cut there.
        for (const [size, width] of Object.entries(locale === 'en' ? widths : { min: 220 })) {
          await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
          await expect(notice).toBeVisible()
          await expect(notice).toHaveText(NOTICE[locale])
          const panelBox = (await panel.boundingBox())!
          const box = (await notice.boundingBox())!
          const cut = await notice.evaluate((node) => node.scrollWidth - node.clientWidth)
          const where = `${size} ${Math.round(panelBox.width)}px ${theme} ${locale}`
          expect(cut, `notice overflows sideways at ${where}`).toBeLessThanOrEqual(0)
          expect(box.x, `notice starts outside the panel at ${where}`).toBeGreaterThanOrEqual(
            panelBox.x - 0.5
          )
          expect(
            box.x + box.width,
            `notice ends outside the panel at ${where}`
          ).toBeLessThanOrEqual(panelBox.x + panelBox.width + 0.5)
          await orcaPage.screenshot({
            animations: 'disabled',
            clip: panelBox,
            path: testInfo.outputPath(
              `stale-notice-${size}-${Math.round(panelBox.width)}px-${theme}-${locale}.png`
            )
          })
        }
      }
    }
  } finally {
    await restoreRuntimeCall(electronApp).catch(() => undefined)
  }
})
