/**
 * ORCA-1783: after a full renderer reload a lead's chat said "No live terminal" and never
 * reconnected, though its PTY ran. The chat read its PTY id from a ref during render, so when the
 * restored pane attached after the last render and nothing else in the store changed, the composer
 * kept the empty id. This test lands the attach late and holds the tab and title still.
 */
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { execInTerminal, waitForActiveTerminalManager } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

const NO_PTY = 'No live terminal — toggle back to reconnect.'
const ATTACH_DELAY_MS = 6_000

async function viewModeOf(page: Page, worktreeId: string, tabId: string): Promise<string> {
  return page.evaluate(
    ({ worktreeId, tabId }) =>
      (window.__store!.getState().unifiedTabsByWorktree[worktreeId] ?? []).find(
        (one) => one.contentType === 'terminal' && one.entityId === tabId
      )?.viewMode ?? 'missing',
    { worktreeId, tabId }
  )
}

async function ptyOf(page: Page, tabId: string): Promise<string | null> {
  return page.evaluate(
    (tabId) => window.__store!.getState().ptyIdsByTabId?.[tabId]?.[0] ?? null,
    tabId
  )
}

test('a lead chat reconnects to its running PTY when the restored pane attaches after its last render', async ({
  electronApp,
  orcaPage
}) => {
  test.setTimeout(180_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActiveTerminalManager(orcaPage, 30_000)
  await writeSettings(orcaPage, {
    experimentalNativeChat: true,
    agentDefaultSurface: 'chat',
    uiLanguage: 'en'
  })
  const tabId = await orcaPage.evaluate(
    (worktreeId) =>
      window.__store!.getState().createTab(worktreeId, undefined, undefined, {
        activate: true,
        viewMode: 'chat',
        launchAgent: 'claude-agent-teams'
      }).id,
    worktreeId
  )
  await expect.poll(() => ptyOf(orcaPage, tabId), { timeout: 30_000 }).not.toBeNull()
  const ptyId = (await ptyOf(orcaPage, tabId))!
  // Why the title: a running Claude names its pane, which keeps the tab in chat after a reload.
  await execInTerminal(orcaPage, ptyId, `printf '\\033]0;✳ Claude Code\\007'; exec sleep 3600`)
  await expect(orcaPage.getByRole('textbox', { name: /Ask anything/ }).last()).toBeVisible({
    timeout: 30_000
  })
  const settled = await orcaPage.evaluate((tabId) => {
    const state = window.__store!.getState()
    return {
      title: Object.values(state.tabsByWorktree)
        .flat()
        .find((tab) => tab.id === tabId)!.title,
      runtimeTitles: state.runtimePaneTitlesByTabId[tabId] ?? {}
    }
  }, tabId)
  expect(settled.title).toBe('✳ Claude Code')

  // Why: the owner's restored lead attached after the chat's last render; delay the reattach to match.
  await electronApp.evaluate(({ ipcMain }, delayMs) => {
    const handlers = (
      ipcMain as unknown as {
        _invokeHandlers: Map<string, (...args: unknown[]) => unknown>
      }
    )._invokeHandlers
    const spawn = handlers.get('pty:spawn')!
    handlers.set('pty:spawn', async (...args: unknown[]) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
      return spawn(...args)
    })
  }, ATTACH_DELAY_MS)
  await orcaPage.reload({ waitUntil: 'domcontentloaded' })
  await waitForSessionReady(orcaPage)
  // Why: put in place now what the attach would write, so the attach itself re-renders nothing.
  await orcaPage.evaluate(
    ({ tabId, settled }) => {
      window.__store!.setState((state) => ({
        tabsByWorktree: Object.fromEntries(
          Object.entries(state.tabsByWorktree).map(([worktreeId, tabs]) => [
            worktreeId,
            tabs.map(({ pendingActivationSpawn: _pending, ...tab }) =>
              tab.id === tabId ? { ...tab, title: settled.title } : tab
            )
          ])
        ),
        runtimePaneTitlesByTabId: {
          ...state.runtimePaneTitlesByTabId,
          [tabId]: settled.runtimeTitles
        }
      }))
    },
    { tabId, settled }
  )

  expect(await viewModeOf(orcaPage, worktreeId, tabId)).toBe('chat')
  expect(await ptyOf(orcaPage, tabId)).toBe(ptyId)
  // The chat takes its PTY back on its own once the attach lands: no toggle, no focus, no title change.
  await expect(orcaPage.getByRole('textbox', { name: /Ask anything/ }).last()).toBeVisible({
    timeout: ATTACH_DELAY_MS + 15_000
  })
  await expect(orcaPage.getByRole('textbox', { name: NO_PTY })).toHaveCount(0)
})
