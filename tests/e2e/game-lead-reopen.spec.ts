import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { TEST_REPO_PATH_FILE } from './global-setup'
import { waitForActivePanePtyId, waitForActiveTerminalManager } from './helpers/terminal'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { attachRepoAndOpenTerminal, createRestartSession } from './helpers/orca-restart'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'

// ORCA-1686: the + menu's Reopen team failed with "Claude exited instead of reopening the
// conversation… the pane printed nothing", twice, while the kept conversation was in the store.

test.describe.configure({ mode: 'serial' })
test.skip(process.platform === 'win32', 'the stand-in claude is a bash script')

type Reopen = { resumed?: { handle: string }; live?: { handle: string }; resumeError?: string }

/** A stand-in `claude`: `stays` keeps it up as Claude does; otherwise it refuses as Claude does. */
function writeFakeClaude(dir: string, stays: boolean): string {
  const sleeper = path.join(dir, 'sleeper')
  copyFileSync(execFileSync('which', ['sleep'], { encoding: 'utf8' }).trim(), sleeper)
  chmodSync(sleeper, 0o755)
  if (process.platform === 'darwin') {
    execFileSync('codesign', ['--force', '-s', '-', sleeper], { stdio: 'ignore' })
  }
  const script = path.join(dir, 'claude')
  writeFileSync(
    script,
    [
      '#!/bin/bash',
      // Why argv0: Orca names a pane's foreground by it, and a real Claude reads as `claude`.
      '[ -z "$FAKE_CLAUDE_NAMED" ] && FAKE_CLAUDE_NAMED=1 exec -a claude /bin/bash "$0" "$@"',
      'while [ "$#" -gt 0 ]; do [ "$1" = "--resume" ] && id="$2"; shift; done',
      stays
        ? `echo "FAKE_CLAUDE_RESUMED $id"; exec -a claude ${JSON.stringify(sleeper)} 900`
        : `${JSON.stringify(sleeper)} 3; echo "No conversation found with session ID: $id"; exit 1`,
      ''
    ].join('\n')
  )
  chmodSync(script, 0o755)
  return script
}

/** Opens a project with a kept lead whose conversation is in the store, as the owner had it. */
async function openProjectWithKeptLead(
  page: Page,
  app: ElectronApplication,
  session: ReturnType<typeof createRestartSession>,
  fakeClaude: string
): Promise<{ worktreeId: string; sessionId: string }> {
  const repoPath = readFileSync(TEST_REPO_PATH_FILE, 'utf8').trim()
  const worktreeId = await attachRepoAndOpenTerminal(page, repoPath)
  await waitForSessionReady(page)
  await waitForActiveWorktree(page)
  await ensureTerminalVisible(page)
  await waitForActiveTerminalManager(page, 30_000)
  await waitForActivePanePtyId(page)
  await writeSettings(page, { agentCmdOverrides: { claude: fakeClaude } })
  const appUserDataDir = await app.evaluate(({ app: electron }) => electron.getPath('userData'))
  const sessionId = randomUUID()
  session.seedClaudeTranscriptStore({ appUserDataDir, sessionId })
  const place = await page.evaluate((id) => {
    const state = window.__store!.getState()
    const repoId = state.getKnownWorktreeById(id)?.repoId
    const repo = state.repos.find((candidate) => candidate.id === repoId)
    return repo ? { connectionId: repo.connectionId ?? null, path: repo.path } : null
  }, worktreeId)
  expect(place).not.toBeNull()
  const leadsDir = path.join(appUserDataDir, 'orchestrator-game-leads')
  mkdirSync(leadsDir, { recursive: true })
  const placeName = createHash('sha256')
    .update(`place:${place!.connectionId ?? 'local'}:${place!.path.replace(/[\\/]+$/, '')}`)
    .digest('hex')
    .slice(0, 32)
  writeFileSync(
    path.join(leadsDir, `${placeName}.lead.json`),
    JSON.stringify({ sessionId, agentArgs: '--teammate-mode auto', worktreeId, accountId: null })
  )
  return { worktreeId, sessionId }
}

async function withApp(
  testInfo: TestInfo,
  stays: boolean,
  run: (args: {
    page: Page
    client: RuntimeClient
    worktreeId: string
    sessionId: string
  }) => Promise<void>
): Promise<void> {
  const fakeDir = mkdtempSync(path.join(os.tmpdir(), 'orca-1686-fake-claude-'))
  const session = createRestartSession(testInfo)
  let app: ElectronApplication | null = null
  try {
    const launched = await session.launch()
    app = launched.app
    const kept = await openProjectWithKeptLead(
      launched.page,
      app,
      session,
      writeFakeClaude(fakeDir, stays)
    )
    const client = new RuntimeClient(session.userDataDir, 60_000, null, null)
    await run({ page: launched.page, client, ...kept })
  } finally {
    if (app) {
      await session.close(app)
    }
    await session.dispose()
    rmSync(fakeDir, { recursive: true, force: true })
  }
}

test('Reopen team resumes a kept lead whose conversation is in the store', async ({
  flushRendererRecoveryEvidenceQueue
}, testInfo) => {
  void flushRendererRecoveryEvidenceQueue
  test.setTimeout(180_000)
  await withApp(testInfo, true, async ({ page, client, worktreeId }) => {
    const startedAt = Date.now()
    const reopened = await client.call<Reopen>('game.leadReopen', {
      worktreeId,
      project: 'e2e',
      label: ''
    })
    console.log(
      `[orca-1686] reopen ${Date.now() - startedAt} ms ${JSON.stringify(reopened.result)}`
    )
    await page.screenshot({ path: testInfo.outputPath('after-reopen.png') })
    expect(reopened.result.resumeError).toBeUndefined()
    expect(reopened.result.resumed?.handle).toEqual(expect.any(String))
  })
})

test("a refused reopen from the + menu shows Claude's reason once", async ({
  flushRendererRecoveryEvidenceQueue
}, testInfo) => {
  void flushRendererRecoveryEvidenceQueue
  test.setTimeout(180_000)
  await withApp(testInfo, false, async ({ page, sessionId }) => {
    const menu = page.getByRole('menu').first()
    const reopen = menu.getByRole('menuitem', { name: /Reopen team/ })
    await expect(async () => {
      if (!(await reopen.isVisible())) {
        await page.getByRole('button', { name: 'New tab' }).first().click()
      }
      await expect(reopen).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    const startedAt = Date.now()
    await reopen.click()
    const toasts = page.locator('[data-sonner-toast]', { hasText: 'Could not reopen' })
    await expect(toasts.first()).toBeVisible({ timeout: 60_000 })
    console.log(`[orca-1686] toast after ${Date.now() - startedAt} ms`)
    // Why a pause: a second toast for one click lands beside the first.
    await page.waitForTimeout(1_500)
    const texts = await toasts.allInnerTexts()
    console.log(`[orca-1686] toasts ${JSON.stringify(texts)}`)
    await page.screenshot({ path: testInfo.outputPath('refused-reopen-toast.png') })
    expect(texts).toHaveLength(1)
    expect(texts[0]).toContain(`No conversation found with session ID: ${sessionId}`)
  })
})
