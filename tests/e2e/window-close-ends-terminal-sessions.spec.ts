/**
 * ORCA-1806: developers close the Orca window with its X while Claude runs, confirm the
 * running-process prompt, and the agent keeps running: the reopened window brings the
 * same session back. Ending the sessions must kill the agent (checked by pid) and leave
 * nothing to restore; keeping them stays possible, and says they come back.
 */
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import {
  ensureTerminalVisible,
  getActiveTabId,
  getWorktreeTabs,
  waitForActiveWorktree,
  waitForSessionReady
} from './helpers/store'
import {
  execInTerminal,
  waitForActivePanePtyId,
  waitForActiveTerminalManager,
  waitForPaneCount
} from './helpers/terminal'

type FakeClaude = { command: string; pidFile: string; dispose: () => void }

// Why a stand-in named `claude`: the pid file proves whether the agent survived.
function createFakeClaude(): FakeClaude {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-window-claude-'))
  const pidFile = path.join(dir, 'pid')
  writeFileSync(
    path.join(dir, 'claude'),
    `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))\nprocess.stdin.resume()\nsetInterval(() => {}, 60_000)\n`
  )
  chmodSync(path.join(dir, 'claude'), 0o755)
  return {
    command: path.join(dir, 'claude'),
    pidFile,
    dispose: () => {
      try {
        process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL')
      } catch {
        // Already gone, which is what the first test wants.
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function startAgentTab(
  page: Page,
  agent: FakeClaude
): Promise<{ worktreeId: string; tabId: string; pid: number }> {
  await waitForSessionReady(page)
  const worktreeId = await waitForActiveWorktree(page)
  await ensureTerminalVisible(page)
  const hasPaneManager = await waitForActiveTerminalManager(page, 30_000)
    .then(() => true)
    .catch(() => false)
  test.skip(!hasPaneManager, 'Electron automation never mounted the live TerminalPane manager.')
  await waitForPaneCount(page, 1, 30_000)
  const tabId = (await getActiveTabId(page))!
  const ptyId = await waitForActivePanePtyId(page)
  await execInTerminal(page, ptyId, agent.command)
  await expect
    .poll(() => existsSync(agent.pidFile), { timeout: 20_000, message: 'fake claude never ran' })
    .toBe(true)
  await expect
    .poll(
      async () =>
        (await page.evaluate((id) => window.api.pty.inspectProcess(id), ptyId)).hasChildProcesses,
      { timeout: 20_000 }
    )
    .toBe(true)
  return { worktreeId, tabId, pid: Number(readFileSync(agent.pidFile, 'utf8')) }
}

/** The window's own X (red traffic light / Cmd+Shift+W), not Cmd+Q, answered with `choice`. */
async function closeWindowAndReopen(
  app: ElectronApplication,
  page: Page,
  choice: RegExp,
  screenshotPath: string
): Promise<Page> {
  const reopened = app.waitForEvent('window', { timeout: 60_000 })
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close()
  })
  const dialog = page.getByRole('dialog')
  await expect(dialog, 'X on a window with a running agent must ask first').toBeVisible({
    timeout: 15_000
  })
  await page.screenshot({ path: screenshotPath })
  await dialog.getByRole('button', { name: choice }).click()
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), {
      timeout: 20_000,
      message: 'the window never closed'
    })
    .toBe(0)
  await app.evaluate(({ app: electronApp }) => {
    electronApp.emit('activate', {}, false)
  })
  const page2 = await reopened
  await waitForSessionReady(page2)
  return page2
}

test.describe.configure({ mode: 'serial' })

test('ending the sessions on window X kills the agent and the reopened window has no old tab', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.skip(
    process.platform !== 'darwin',
    'Only macOS keeps the app alive after its window closes.'
  )
  test.setTimeout(180_000)
  const agent = createFakeClaude()
  try {
    const { worktreeId, tabId, pid } = await startAgentTab(orcaPage, agent)
    // Why `|Close`: main's prompt offers only Close, so the same spec runs against it.
    const reopened = await closeWindowAndReopen(
      electronApp,
      orcaPage,
      /^(End sessions and close|Close)$/,
      testInfo.outputPath('close-window-prompt.png')
    )
    await expect
      .poll(() => isAlive(pid), { timeout: 15_000, message: 'the ended agent kept running' })
      .toBe(false)
    // Why wait: activation may adopt or resume a session after the first paint.
    await reopened.waitForTimeout(3_000)
    const tabs = (await getWorktreeTabs(reopened, worktreeId)).map((tab) => tab.id)
    await reopened.screenshot({ path: testInfo.outputPath('reopened.png') })
    expect(tabs, 'the ended session came back with the reopened window').not.toContain(tabId)
    expect(isAlive(pid)).toBe(false)
  } finally {
    agent.dispose()
  }
})

test('keeping the sessions on window X leaves the agent running and the window brings it back', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.skip(
    process.platform !== 'darwin',
    'Only macOS keeps the app alive after its window closes.'
  )
  test.setTimeout(180_000)
  const agent = createFakeClaude()
  try {
    const { worktreeId, tabId, pid } = await startAgentTab(orcaPage, agent)
    const reopened = await closeWindowAndReopen(
      electronApp,
      orcaPage,
      /^Keep running$/,
      testInfo.outputPath('close-window-prompt.png')
    )
    expect(isAlive(pid), 'Keep running must not end the agent').toBe(true)
    await expect
      .poll(async () => (await getWorktreeTabs(reopened, worktreeId)).map((tab) => tab.id), {
        timeout: 15_000
      })
      .toContain(tabId)
    await reopened.screenshot({ path: testInfo.outputPath('reopened.png') })
  } finally {
    agent.dispose()
  }
})
