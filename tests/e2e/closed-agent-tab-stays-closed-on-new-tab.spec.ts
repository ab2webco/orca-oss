/**
 * ORCA-1806: a developer closes a terminal tab running Claude with its X, then clicks +
 * for a new terminal, and the closed session comes back. X on a live agent asks first,
 * confirming ends the agent for good (checked by pid), and + opens exactly one new tab.
 */
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { worktreeRowSurface } from './worktree-row-locators'
import {
  ensureTerminalVisible,
  getActiveTabId,
  getActiveWorktreeId,
  getWorktreeTabs,
  waitForActiveWorktree,
  waitForSessionReady
} from './helpers/store'
import {
  execInTerminal,
  waitForActivePaneHookDescriptor,
  waitForActivePanePtyId,
  waitForActiveTerminalManager,
  waitForPaneCount
} from './helpers/terminal'

const SORTABLE_TAB = '[data-testid="sortable-tab"]'

type FakeClaude = { command: string; pidFile: string; dispose: () => void }

// Why a stand-in named `claude`: the close prompt and the agent copy key off the
// foreground process, and the pid file lets the test prove the process died.
function createFakeClaude(): FakeClaude {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-close-claude-'))
  const pidFile = path.join(dir, 'pid')
  const source = `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))
process.stdin.resume()
setInterval(() => {}, 60_000)
`
  writeFileSync(path.join(dir, 'claude'), `#!/usr/bin/env node\n${source}`)
  chmodSync(path.join(dir, 'claude'), 0o755)
  return {
    command: path.join(dir, 'claude'),
    pidFile,
    dispose: () => rmSync(dir, { recursive: true, force: true })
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

async function startFakeClaude(page: Page, agent: FakeClaude): Promise<number> {
  const ptyId = await waitForActivePanePtyId(page)
  await execInTerminal(page, ptyId, agent.command)
  await expect
    .poll(() => existsSync(agent.pidFile), { timeout: 20_000, message: 'fake claude never ran' })
    .toBe(true)
  await expect
    .poll(
      async () =>
        (await page.evaluate((id) => window.api.pty.inspectProcess(id), ptyId)).hasChildProcesses,
      { timeout: 20_000, message: 'the agent never showed as a child of the shell' }
    )
    .toBe(true)
  return Number(readFileSync(agent.pidFile, 'utf8'))
}

async function clickNewTerminal(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'New tab' }).first().click({ force: true })
  const item = page.getByRole('menuitem', { name: /New Terminal/i }).first()
  await item.click({ force: true })
  await expect(item).toBeHidden({ timeout: 3_000 })
}

test.describe.configure({ mode: 'serial' })

test('a Claude tab closed with X asks, ends the agent, and + opens one new terminal', async ({
  orcaPage
}, testInfo) => {
  test.skip(process.platform === 'win32', 'The stand-in agent is a POSIX script.')
  test.setTimeout(150_000)
  const agent = createFakeClaude()
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    const hasPaneManager = await waitForActiveTerminalManager(orcaPage, 30_000)
      .then(() => true)
      .catch(() => false)
    test.skip(!hasPaneManager, 'Electron automation never mounted the live TerminalPane manager.')
    await waitForPaneCount(orcaPage, 1, 30_000)

    // Why a second tab first: a developer keeps working in the workspace, so the tab bar
    // and its + stay on screen after the close.
    const keptTabId = (await getActiveTabId(orcaPage))!
    await orcaPage.evaluate((id) => {
      const state = window.__store!.getState()
      const tab = state.createTab(id)
      state.setActiveTab(tab.id)
    }, worktreeId)
    await expect.poll(() => getActiveTabId(orcaPage)).not.toBe(keptTabId)
    const agentTabId = (await getActiveTabId(orcaPage))!
    await waitForPaneCount(orcaPage, 1, 30_000)
    const pid = await startFakeClaude(orcaPage, agent)

    const agentTab = orcaPage.locator(`${SORTABLE_TAB}[data-tab-id="${agentTabId}"]`).first()
    await agentTab.hover()
    await agentTab.getByRole('button', { name: /^Close tab /i }).click()
    const dialog = orcaPage.getByRole('alertdialog').or(orcaPage.getByRole('dialog'))
    await expect(dialog.first(), 'X on a live agent must ask first').toBeVisible({
      timeout: 15_000
    })
    await orcaPage.screenshot({ path: testInfo.outputPath('close-confirm.png') })
    await dialog
      .first()
      .getByRole('button', { name: /^(Stop and Close|Stop Agent)$/ })
      .first()
      .click()
    await expect(agentTab).toHaveCount(0, { timeout: 15_000 })

    await expect
      .poll(() => isAlive(pid), { timeout: 15_000, message: 'the closed agent kept running' })
      .toBe(false)

    const before = (await getWorktreeTabs(orcaPage, worktreeId)).map((tab) => tab.id)
    expect(before).toEqual([keptTabId])
    await clickNewTerminal(orcaPage)
    // Why wait: a restore or reattach of the closed session lands after the new tab.
    await orcaPage.waitForTimeout(3_000)
    const after = (await getWorktreeTabs(orcaPage, worktreeId)).map((tab) => tab.id)
    await orcaPage.screenshot({ path: testInfo.outputPath('after-new-tab.png') })
    expect(after).not.toContain(agentTabId)
    expect(after.length, `+ must open exactly one tab: ${JSON.stringify(after)}`).toBe(2)
    expect(await orcaPage.locator(SORTABLE_TAB).count()).toBe(2)
    expect(isAlive(pid)).toBe(false)
  } finally {
    agent.dispose()
  }
})

test('the last Claude tab closed with X stays closed when the workspace opens again', async ({
  orcaPage
}, testInfo) => {
  test.skip(process.platform === 'win32', 'The stand-in agent is a POSIX script.')
  test.setTimeout(150_000)
  const agent = createFakeClaude()
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    const hasPaneManager = await waitForActiveTerminalManager(orcaPage, 30_000)
      .then(() => true)
      .catch(() => false)
    test.skip(!hasPaneManager, 'Electron automation never mounted the live TerminalPane manager.')
    // Why one tab: the developer's Claude tab is the workspace's only one, so the close
    // empties it and the next + or open runs the empty-workspace activation.
    await orcaPage.evaluate((id) => {
      const state = window.__store!.getState()
      const tabs = state.tabsByWorktree[id] ?? []
      for (const tab of tabs.slice(1)) {
        state.closeTab(tab.id)
      }
    }, worktreeId)
    await expect.poll(async () => (await getWorktreeTabs(orcaPage, worktreeId)).length).toBe(1)
    await waitForPaneCount(orcaPage, 1, 30_000)
    const agentTabId = (await getActiveTabId(orcaPage))!
    const { paneKey } = await waitForActivePaneHookDescriptor(orcaPage)
    const closedPtyId = await waitForActivePanePtyId(orcaPage)
    const pid = await startFakeClaude(orcaPage, agent)
    // Why: a live Claude reports a working turn with its session id; that is what
    // makes Orca keep a resume record for the pane.
    await orcaPage.evaluate(
      ({ key, wtId, sessionId }) => {
        window.__store
          ?.getState()
          .setAgentStatus(
            key,
            { state: 'working', prompt: 'refactor the parser', agentType: 'claude' },
            'Claude Code',
            undefined,
            { worktreeId: wtId },
            { providerSession: { key: 'session_id', id: sessionId } }
          )
      },
      { key: paneKey, wtId: worktreeId, sessionId: randomUUID() }
    )
    await expect
      .poll(
        () =>
          orcaPage.evaluate(
            (key) => Boolean(window.__store?.getState().sleepingAgentSessionsByPaneKey[key]),
            paneKey
          ),
        { message: 'the working Claude pane never got a resume record' }
      )
      .toBe(true)

    const agentTab = orcaPage.locator(`${SORTABLE_TAB}[data-tab-id="${agentTabId}"]`).first()
    await agentTab.hover()
    await agentTab.getByRole('button', { name: /^Close tab /i }).click()
    const dialog = orcaPage.getByRole('alertdialog').or(orcaPage.getByRole('dialog'))
    await expect(dialog.first(), 'X on a live agent must ask first').toBeVisible({
      timeout: 15_000
    })
    await orcaPage.screenshot({ path: testInfo.outputPath('close-confirm.png') })
    await dialog
      .first()
      .getByRole('button', { name: /^(Stop and Close|Stop Agent)$/ })
      .first()
      .click()
    await expect(agentTab).toHaveCount(0, { timeout: 15_000 })
    await orcaPage.screenshot({ path: testInfo.outputPath('after-close.png') })
    const afterClose = await orcaPage.evaluate(
      ({ id, key }) => {
        const state = window.__store!.getState()
        return {
          activeWorktreeId: state.activeWorktreeId,
          tabs: (state.tabsByWorktree[id] ?? []).length,
          record: Boolean(state.sleepingAgentSessionsByPaneKey[key])
        }
      },
      { id: worktreeId, key: paneKey }
    )
    testInfo.annotations.push({ type: 'after-close', description: JSON.stringify(afterClose) })
    expect(afterClose.tabs).toBe(0)

    // The developer opens the workspace again right away from its sidebar row: the same
    // activation a click runs, racing the close's asynchronous PTY kill.
    if (afterClose.activeWorktreeId !== worktreeId) {
      await worktreeRowSurface(orcaPage, worktreeId).click()
      await expect.poll(() => getActiveWorktreeId(orcaPage)).toBe(worktreeId)
    }
    const newTab = orcaPage.getByRole('button', { name: 'New tab' }).first()
    if (await newTab.isVisible().catch(() => false)) {
      const before = (await getWorktreeTabs(orcaPage, worktreeId)).length
      testInfo.annotations.push({ type: 'tabs-before-plus', description: String(before) })
      await clickNewTerminal(orcaPage)
    }
    await orcaPage.waitForTimeout(4_000)
    await orcaPage.screenshot({ path: testInfo.outputPath('after-new-tab.png') })
    const after = await orcaPage.evaluate(
      ({ id, key }) => {
        const state = window.__store!.getState()
        return {
          tabs: (state.tabsByWorktree[id] ?? []).map((tab) => ({
            id: tab.id,
            title: tab.title,
            customTitle: tab.customTitle ?? null
          })),
          record: Boolean(state.sleepingAgentSessionsByPaneKey[key]),
          resumeClaims: Object.keys(state.automaticAgentResumeClaimsByTabId ?? {}).length,
          ptyIds: (state.tabsByWorktree[id] ?? []).flatMap((tab) => [
            ...(state.ptyIdsByTabId[tab.id] ?? []),
            ...Object.values(state.terminalLayoutsByTabId[tab.id]?.ptyIdsByLeafId ?? {})
          ])
        }
      },
      { id: worktreeId, key: paneKey }
    )
    testInfo.annotations.push({ type: 'after-plus', description: JSON.stringify(after) })
    expect(after.resumeClaims, `the closed Claude came back: ${JSON.stringify(after)}`).toBe(0)
    expect(after.ptyIds, `the closed PTY came back: ${JSON.stringify(after)}`).not.toContain(
      closedPtyId
    )
    expect(after.tabs.length, `reopening must show exactly one tab: ${JSON.stringify(after)}`).toBe(
      1
    )
    await expect
      .poll(() => isAlive(pid), { timeout: 15_000, message: 'the closed agent kept running' })
      .toBe(false)
  } finally {
    agent.dispose()
  }
})
