/**
 * ORCA-1783: a tab closed after its PTY had already died came back on the next reload. No PTY
 * exit retired it, so once the host's terminal membership had a revision the store restored the
 * tab from it. A stop that keeps history leaves exactly that: a listed tab with a dead PTY.
 */
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActiveTerminalManager } from './helpers/terminal'

async function rpc<T>(page: Page, method: string, params: Record<string, unknown>): Promise<T> {
  const response = await page.evaluate(
    ({ method, params }) => window.api.runtime.call({ method, params }),
    { method, params }
  )
  if (!response.ok) {
    throw new Error(`${method}: ${response.error.message}`)
  }
  return response.result as T
}

async function openShellTab(page: Page, worktreeId: string): Promise<string> {
  const tabId = await page.evaluate(
    (id) => window.__store!.getState().createTab(id, undefined, undefined, { activate: true }).id,
    worktreeId
  )
  await expect
    .poll(() => livePtyId(page, tabId), {
      timeout: 30_000,
      message: `tab ${tabId} never got a PTY`
    })
    .not.toBe('')
  return tabId
}

function livePtyId(page: Page, tabId: string): Promise<string> {
  return page.evaluate((id) => window.__store?.getState().ptyIdsByTabId[id]?.[0] ?? '', tabId)
}

function rendererTabIds(page: Page, worktreeId: string): Promise<string[]> {
  return page.evaluate(
    (id) => (window.__store?.getState().tabsByWorktree[id] ?? []).map((tab) => tab.id),
    worktreeId
  )
}

/** Main's session, which a reload reads back: the renderer drops a closed tab at once. */
function hostSession(
  page: Page,
  worktreeId: string
): Promise<{ tabIds: string[]; revision: number }> {
  return page.evaluate(async (id) => {
    const session = await window.api.session.get()
    const separator = id.indexOf('::')
    const repoId = separator === -1 ? id : id.slice(0, separator)
    return {
      tabIds: (session.tabsByWorktree[id] ?? []).map((tab) => tab.id),
      revision: session.terminalTopologyRevisionByRepoId?.[repoId] ?? 0
    }
  }, worktreeId)
}

test('a tab closed after its PTY died stays closed after a reload, and the open tab beside it comes back', async ({
  orcaPage
}) => {
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActiveTerminalManager(orcaPage, 30_000)
  const closingTab = await openShellTab(orcaPage, worktreeId)
  const keptTab = await openShellTab(orcaPage, worktreeId)
  // Why a live close first: its PTY exit gives the host membership the revision that let it win.
  const liveClosedTab = await openShellTab(orcaPage, worktreeId)
  await orcaPage.evaluate((id) => window.__store!.getState().closeTab(id), liveClosedTab)
  await expect
    .poll(() => hostSession(orcaPage, worktreeId), {
      timeout: 15_000,
      message: 'the live close never settled in the host membership'
    })
    .toMatchObject({ tabIds: expect.arrayContaining([closingTab, keptTab]) })
  expect((await hostSession(orcaPage, worktreeId)).revision).toBeGreaterThan(0)

  const closingPtyId = await livePtyId(orcaPage, closingTab)
  const { terminals } = await rpc<{ terminals: { handle: string; tabId: string }[] }>(
    orcaPage,
    'terminal.list',
    { worktree: `id:${worktreeId}` }
  )
  const handle = terminals.find((terminal) => terminal.tabId === closingTab)?.handle
  expect(handle, 'terminal.list has no handle for the tab').toBeTruthy()
  await rpc(orcaPage, 'terminal.stopExact', {
    worktree: `id:${worktreeId}`,
    expectedPtyIds: [closingPtyId],
    keepHistory: true,
    targetOnly: true
  })
  expect((await hostSession(orcaPage, worktreeId)).tabIds).toContain(closingTab)

  const { close } = await rpc<{ close: { ptyKilled: boolean } }>(orcaPage, 'terminal.close', {
    terminal: handle
  })
  // Why asserted: the owner's report was exactly this close of an already dead PTY.
  expect(close.ptyKilled).toBe(false)
  await expect
    .poll(async () => (await hostSession(orcaPage, worktreeId)).tabIds, {
      timeout: 15_000,
      message: 'the host session still lists the closed tab'
    })
    .not.toContain(closingTab)

  await orcaPage.reload({ waitUntil: 'domcontentloaded' })
  await waitForSessionReady(orcaPage)
  await expect
    .poll(() => rendererTabIds(orcaPage, worktreeId), {
      timeout: 30_000,
      message: 'tabs after the reload'
    })
    .toContain(keptTab)
  expect(await rendererTabIds(orcaPage, worktreeId)).not.toContain(closingTab)
  const afterReload = await hostSession(orcaPage, worktreeId)
  expect(afterReload.tabIds).toContain(keptTab)
  expect(afterReload.tabIds).not.toContain(closingTab)
})
