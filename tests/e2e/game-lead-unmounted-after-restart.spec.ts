/**
 * ORCA-1783: after Orca restarts, a lead whose tab the window has not mounted yet is still listed
 * while the daemon runs its agent. The owner saw 1 of 4 leads listed and "No hay lead en este
 * proyecto" for the others, whose PTYs the daemon still ran but no provider had attached.
 *
 * Why a copied `sleep` named `claude`: Orca reads only the foreground process name, as in
 * game-lead-restart-registry.
 */

import { execFileSync, execSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { TEST_REPO_PATH_FILE } from './global-setup'
import { attachRepoAndOpenTerminal, createRestartSession } from './helpers/orca-restart'
import { writeSettings } from './helpers/settings-write'
import {
  ensureTerminalVisible,
  switchToWorktree,
  waitForActiveWorktree,
  waitForSessionReady
} from './helpers/store'
import {
  execInTerminal,
  waitForActivePaneHookDescriptor,
  waitForActivePanePtyId
} from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeWorktreeCreateResult } from '../../src/shared/runtime-types'

type Leads = { leads: { project: string; handle: string; paneKey?: string }[] }

function fakeClaudeRunning(fakeDir: string): boolean {
  try {
    return execSync(`pgrep -f ${JSON.stringify(fakeDir)}`, { encoding: 'utf8' }).trim() !== ''
  } catch {
    return false
  }
}

test('lists a lead after a restart while its tab is not mounted and the daemon still runs it', async ({
  flushRendererRecoveryEvidenceQueue
}, testInfo) => {
  void flushRendererRecoveryEvidenceQueue
  test.setTimeout(240_000)
  test.skip(process.platform === 'win32', 'The fake Claude is a copy of the POSIX sleep binary')
  const repoPath = existsSync(TEST_REPO_PATH_FILE)
    ? readFileSync(TEST_REPO_PATH_FILE, 'utf8').trim()
    : ''
  test.skip(!repoPath || !existsSync(repoPath), 'Global setup did not produce a seeded test repo')

  const fakeDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-unmounted-lead-'))
  const fakeClaude = path.join(fakeDir, 'claude')
  copyFileSync(execFileSync('which', ['sleep'], { encoding: 'utf8' }).trim(), fakeClaude)
  chmodSync(fakeClaude, 0o755)
  if (process.platform === 'darwin') {
    execFileSync('codesign', ['--force', '-s', '-', fakeClaude], { stdio: 'ignore' })
  }

  const session = createRestartSession(testInfo)
  let firstApp: ElectronApplication | null = null
  let secondApp: ElectronApplication | null = null
  let ownWorktree: { path: string; branch: string } | null = null
  try {
    const first = await session.launch()
    firstApp = first.app
    await attachRepoAndOpenTerminal(first.page, repoPath)
    await waitForSessionReady(first.page)
    await writeSettings(first.page, { uiLanguage: 'es' })
    await ensureTerminalVisible(first.page)
    const ptyId = await waitForActivePanePtyId(first.page)
    const { paneKey } = await waitForActivePaneHookDescriptor(first.page)
    const client = new RuntimeClient(session.userDataDir, 30_000, null, null)
    const lead = (
      await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', { paneKey })
    ).result.terminal.handle
    const { worktreeId } = (
      await client.call<{ terminal: { worktreeId: string } }>('terminal.show', { terminal: lead })
    ).result.terminal
    await expect
      .poll(async () =>
        (
          await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
        ).result.worktrees.some((one) => one.id === worktreeId)
      )
      .toBe(true)
    await execInTerminal(first.page, ptyId, `${JSON.stringify(fakeClaude)} 900`)
    await expect.poll(() => fakeClaudeRunning(fakeDir), { timeout: 15_000 }).toBe(true)
    const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
      terminalHandle: lead,
      project: 'e2e-game',
      label: 'Ana',
      claim: true
    })
    expect(registered.result).toEqual({ registered: true })

    // Why another worktree: the restarted window opens there, so the lead's tab never mounts. Why its
    // own: a worktree another spec seeded may be gone by the time this one runs (ORCA-1821 F5).
    const repoId = worktreeId.split('::')[0]
    const created = (
      await client.call<RuntimeWorktreeCreateResult>('worktree.create', {
        repo: `id:${repoId}`,
        name: `unmounted-lead-${Date.now()}`,
        noParent: true,
        activate: false
      })
    ).result.worktree
    ownWorktree = { path: created.git.path, branch: created.git.branch }
    const other = created.id
    expect(other).not.toBe(worktreeId)
    await expect
      .poll(() =>
        first.page.evaluate(
          (id) => Boolean(window.__store?.getState().getKnownWorktreeById(id)),
          other
        )
      )
      .toBe(true)
    await switchToWorktree(first.page, other)
    await expect.poll(() => waitForActiveWorktree(first.page)).toBe(other)
    await ensureTerminalVisible(first.page)
    await session.close(first.app)
    firstApp = null
    expect(fakeClaudeRunning(fakeDir)).toBe(true)

    const second = await session.launch()
    secondApp = second.app
    await waitForSessionReady(second.page)
    expect(await waitForActiveWorktree(second.page)).toBe(other)
    const again = new RuntimeClient(session.userDataDir, 30_000, null, null)
    // The owner's precondition: the window has no pane for the lead, only the daemon's PTY, and a
    // plain read of it says it is gone.
    type Listed = { terminals: { handle: string; ptyId: string | null; tabId: string }[] }
    let handle = ''
    await expect
      .poll(
        async () => {
          const { terminals } = (await again.call<Listed>('terminal.list', {})).result
          handle = terminals.find((one) => one.ptyId === ptyId)?.handle ?? ''
          return handle
        },
        { timeout: 30_000, message: "the daemon's PTY of the lead was never listed" }
      )
      .not.toBe('')
    await expect(again.call('terminal.inspectProcess', { terminal: handle })).rejects.toThrow(
      /terminal_gone/
    )

    await expect
      .poll(async () => (await again.call<Leads>('game.leads')).result.leads, {
        timeout: 60_000,
        message: 'the unmounted lead was never listed'
      })
      .toEqual([expect.objectContaining({ project: 'e2e-game', paneKey })])

    await second.page.locator('[data-team-sidebar-rail] [data-team-rail="team"]').click()
    const body = second.page.locator('[data-team-sidebar]')
    await expect(body.locator('[data-team-sidebar-team]')).toHaveCount(1, { timeout: 60_000 })
    await expect(body.getByText('No hay lead en este proyecto')).toHaveCount(0)
    await second.page.screenshot({ path: testInfo.outputPath('es-1-unmounted-lead-listed.png') })
  } finally {
    if (secondApp) {
      await session.close(secondApp)
    }
    if (firstApp) {
      await session.close(firstApp)
    }
    await session.dispose()
    rmSync(fakeDir, { recursive: true, force: true })
    // Why git: the app is closed by now, and later specs share the seeded repo.
    if (ownWorktree) {
      for (const args of [
        ['worktree', 'remove', '--force', ownWorktree.path],
        ['branch', '-D', ownWorktree.branch.replace(/^refs\/heads\//, '')]
      ]) {
        try {
          execFileSync('git', ['-C', repoPath, ...args], { stdio: 'ignore' })
        } catch {
          // Why ignore: a worktree Orca never finished creating leaves nothing to remove.
        }
      }
    }
  }
})
