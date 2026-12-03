/**
 * ORCA-708, ORCA-1552: a network source that does not answer in time is shown from its last answer,
 * and the Team tab names it in one quiet line while Orca itself still answers.
 *
 * Real path, no forced reply: a fake gh hangs while a flag file exists, as against a blackholed
 * GitHub, and game.state must answer inside the panel's 15 s read timeout with the review marked
 * stale. The test then lifts the flag, so the hung calls end and every later call fails fast. The
 * hosted-review lookup backs off and fails at once, and the review must stay stale in game.state
 * and in the Team tab until a lookup answers (ORCA-1552).
 */

import { execSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import type { ElectronApplication } from '@stablyai/playwright-test'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { setTheme, THEMES } from './helpers/settings-window'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

// The panel's own game.state timeout (TEAM_RPC_TIMEOUT_MS): past it the panel reads a failure.
const PANEL_READ_TIMEOUT_MS = 15_000
// Why the review alone: every read while gh hangs also marks the project lists, so this line can
// only come from a read made after the hang ended, while lookups fail fast.
const NOTICE = {
  en: 'Showing the last known PR and CI: the source did not answer in time.',
  es: 'Se muestra lo último conocido de PR y CI: la fuente no respondió a tiempo.'
} as const

const fakeGhDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-stale-gh-'))
const hangFlag = path.join(fakeGhDir, 'hang')
const ghLog = path.join(fakeGhDir, 'calls.log')
writeFileSync(hangFlag, '')
const fakeGhBody = `#!/usr/bin/env node
const fs = require('fs')
const args = process.argv.slice(2)
const note = (what) =>
  fs.appendFileSync(${JSON.stringify(ghLog)}, JSON.stringify({ at: Date.now(), pid: process.pid, what }) + '\\n')
const unreachable = () => {
  process.stderr.write('Post "https://api.github.com/graphql": dial tcp: lookup api.github.com: no such host\\n')
  process.exit(1)
}
if (args[0] === '--version') {
  console.log('gh version 2.60.0 (2024-10-01)')
  process.exit(0)
}
if (args[0] === 'api' && args.join(' ').includes('rate_limit')) {
  const bucket = { limit: 5000, remaining: 5000, reset: 0 }
  console.log(JSON.stringify({ resources: { core: bucket, graphql: bucket, search: bucket } }))
  process.exit(0)
}
if (!fs.existsSync(${JSON.stringify(hangFlag)})) {
  note('fail')
  unreachable()
}
// Every PR, CI and list read hangs past the 4 s budget while the flag stands, as against a GitHub
// that never answers. Why it ends at 40 s: an orphan held the Linux worker's teardown past 120 s.
note('hang')
setInterval(() => fs.existsSync(${JSON.stringify(hangFlag)}) || unreachable(), 200)
setTimeout(unreachable, 40000)
`
const fakeGhPath = path.join(fakeGhDir, process.platform === 'win32' ? 'gh.cmd' : 'gh')
if (process.platform === 'win32') {
  writeFileSync(fakeGhPath, '@echo off\nnode "%~dp0\\fake-gh.js" %*\n')
  writeFileSync(path.join(fakeGhDir, 'fake-gh.js'), fakeGhBody)
} else {
  writeFileSync(fakeGhPath, fakeGhBody)
  chmodSync(fakeGhPath, 0o755)
}

type GhCall = { at: number; pid: number; what: 'hang' | 'fail' }

const ghCalls = (): GhCall[] =>
  existsSync(ghLog)
    ? readFileSync(ghLog, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as GhCall)
    : []

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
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

test('a GitHub that hangs, then fails fast in backoff, keeps the review stale in game.state and the Team tab', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  await preferFakeGh(electronApp)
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

  const reads: { phase: 'hung' | 'backoff'; at: number; ms: number; stale: string[] }[] = []
  const readState = async (phase: 'hung' | 'backoff'): Promise<string[]> => {
    await preferFakeGh(electronApp)
    const startedAt = Date.now()
    const state = (
      await client.call<OrchestratorGameState>('game.state', {
        worktreeId,
        terminalHandle: lead,
        paneKey: pane.paneKey
      })
    ).result
    const stale = state.staleSources ?? []
    reads.push({ phase, at: startedAt, ms: Date.now() - startedAt, stale })
    return stale
  }

  try {
    // Hung: with every gh read hanging, each state read still answers inside the panel's timeout.
    await expect
      .poll(() => readState('hung'), {
        timeout: 180_000,
        intervals: [5_000],
        message: 'game.state never marked the review stale while gh hung'
      })
      .toContain('review')

    // The hang ends: the hung calls fail as GitHub becomes unreachable, and every later call fails fast.
    rmSync(hangFlag)
    await expect
      .poll(() => ghCalls().filter((call) => call.what === 'hang' && isRunning(call.pid)).length, {
        timeout: 15_000,
        message: 'a hung gh call still runs after the flag was lifted'
      })
      .toBe(0)
    const hangEndedAt = Date.now()

    // Backoff: the lookup fails at once, and the review stays stale on every read (ORCA-1552).
    for (let index = 0; index < 3; index += 1) {
      if (index > 0) {
        await orcaPage.waitForTimeout(5_000)
      }
      const stale = await readState('backoff')
      expect(stale, `backoff read ${index + 1}: ${JSON.stringify(reads)}`).toContain('review')
    }
    expect(Math.max(...reads.map((one) => one.ms))).toBeLessThan(PANEL_READ_TIMEOUT_MS)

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
    const captures: string[] = []
    for (const locale of ['en', 'es'] as const) {
      await writeSettings(orcaPage, { uiLanguage: locale })
      const notice = panel.getByRole('status').filter({ hasText: NOTICE[locale] })
      // Why 40 s: the panel polls every 20 s, and its read from before the hang ended names more.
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
          const capture = `stale-notice-backoff-${size}-${Math.round(panelBox.width)}px-${theme}-${locale}.png`
          await orcaPage.screenshot({
            animations: 'disabled',
            clip: panelBox,
            path: testInfo.outputPath(capture)
          })
          captures.push(`${capture} at +${Math.round((Date.now() - hangEndedAt) / 1000)} s`)
        }
      }
    }
    // Why: every capture above is from after the hang, while gh fails fast.
    expect(ghCalls().filter((call) => call.what === 'hang' && call.at > hangEndedAt)).toEqual([])
    testInfo.annotations.push({
      type: 'captures after the hang ended',
      description: captures.join(', ')
    })
  } finally {
    testInfo.annotations.push(
      { type: 'game.state reads', description: JSON.stringify(reads) },
      { type: 'gh calls', description: JSON.stringify(ghCalls()) }
    )
  }
})
