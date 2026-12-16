/**
 * ORCA-1775: a structured Claude chat has no terminal beneath it, so its way back is upstream's
 * 'Continue in terminal': the tab menu and the pane header open a terminal tab running a fork of
 * the chat's conversation, and the chat stays open.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import {
  FAKE_CLAUDE_SESSION_ID,
  installFakeClaude,
  readFakeClaudeTerminalLaunches
} from './helpers/claude-chat-fake'

const fake = installFakeClaude()
test.use({ launchEnv: fake.env })

// The label the shared key resolves to in en.json.
const CONTINUE_LABEL = 'Switch to terminal view'
const FORK_ARGV = `--resume ${FAKE_CLAUDE_SESSION_ID} --fork-session`

async function tabCounts(page: Page, worktreeId: string): Promise<Record<string, number>> {
  return page.evaluate((id) => {
    const counts: Record<string, number> = {}
    for (const tab of window.__store!.getState().unifiedTabsByWorktree[id] ?? []) {
      counts[tab.contentType] = (counts[tab.contentType] ?? 0) + 1
    }
    return counts
  }, worktreeId)
}

test('a structured Claude chat continues in a terminal from its tab menu and its header', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(180_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentDefaultSurface: 'chat', experimentalNativeChat: true })

  await orcaPage.getByRole('button', { name: 'New tab' }).first().click({ force: true })
  const claude = orcaPage.getByRole('menuitem', { name: /^Claude(?:\s|$)/i }).first()
  await expect(claude).toBeVisible({ timeout: 15_000 })
  await claude.click({ force: true })
  const composer = orcaPage.getByRole('textbox', { name: /^Ask anything/ })
  await expect(composer).toBeVisible({ timeout: 30_000 })
  await composer.click()
  await orcaPage.keyboard.type('hello')
  await orcaPage.keyboard.press('Enter')
  await expect(orcaPage.getByText('answer:hello')).toBeVisible({ timeout: 30_000 })

  // Why seed the store: main copies the conversation from Claude's shared transcript store, which
  // the stand-in CLI never writes.
  const userData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const projectDir = path.join(userData, 'claude-transcripts', 'projects', '-e2e-repo')
  mkdirSync(projectDir, { recursive: true })
  writeFileSync(
    path.join(projectDir, `${FAKE_CLAUDE_SESSION_ID}.jsonl`),
    `${JSON.stringify({ type: 'summary', sessionId: FAKE_CLAUDE_SESSION_ID })}\n`
  )
  expect(await tabCounts(orcaPage, worktreeId)).toMatchObject({ 'agent-session': 1 })
  const terminalsBefore = (await tabCounts(orcaPage, worktreeId)).terminal ?? 0

  const header = orcaPage.locator('.pane-title-bar[data-chromeless]')
  await expect(header.getByRole('button', { name: CONTINUE_LABEL })).toBeVisible({
    timeout: 15_000
  })
  await header.getByRole('button', { name: CONTINUE_LABEL }).hover()
  await expect(orcaPage.getByRole('tooltip', { name: CONTINUE_LABEL })).toBeVisible()
  await orcaPage.screenshot({ path: testInfo.outputPath('01-chat-header-continue.png') })
  await header.screenshot({ path: testInfo.outputPath('01b-chat-header-close-up.png') })

  await orcaPage.getByText('Claude Chat').first().click({ button: 'right' })
  const menuItem = orcaPage.getByRole('menuitem', { name: CONTINUE_LABEL })
  await expect(menuItem).toBeVisible({ timeout: 10_000 })
  // Why hover first: the item's tooltip says the chat stays, and it waits out the menu's fade-in.
  await menuItem.hover()
  await expect(orcaPage.getByText('This chat stays unchanged.')).toBeVisible()
  await orcaPage.screenshot({ path: testInfo.outputPath('02-chat-tab-menu-continue.png') })
  await orcaPage
    .getByRole('menu')
    .screenshot({ path: testInfo.outputPath('02b-chat-tab-menu-close-up.png') })
  await menuItem.click()

  await expect
    .poll(() => readFakeClaudeTerminalLaunches(fake), { timeout: 30_000 })
    .toContainEqual(expect.stringContaining(FORK_ARGV))
  await expect
    .poll(async () => (await tabCounts(orcaPage, worktreeId)).terminal ?? 0, { timeout: 15_000 })
    .toBe(terminalsBefore + 1)
  expect(await tabCounts(orcaPage, worktreeId)).toMatchObject({ 'agent-session': 1 })
  await orcaPage.screenshot({ path: testInfo.outputPath('03-forked-terminal.png') })

  await orcaPage.getByText('Claude Chat').first().click()
  await header.getByRole('button', { name: CONTINUE_LABEL }).click()
  await expect
    .poll(
      () =>
        readFakeClaudeTerminalLaunches(fake).filter((launch) => launch.includes(FORK_ARGV)).length,
      { timeout: 30_000 }
    )
    .toBe(2)
  await orcaPage.screenshot({ path: testInfo.outputPath('04-header-forked-terminal.png') })
})

test('/exit ends a structured Claude chat: its tab closes and the host drops the session', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(120_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentDefaultSurface: 'chat', experimentalNativeChat: true })
  await orcaPage.getByRole('button', { name: 'New tab' }).first().click({ force: true })
  await orcaPage
    .getByRole('menuitem', { name: /^Claude(?:\s|$)/i })
    .first()
    .click({ force: true })
  const composer = orcaPage.getByRole('textbox', { name: /^Ask anything/ })
  await expect(composer).toBeVisible({ timeout: 30_000 })
  await composer.click()
  await orcaPage.keyboard.type('hello')
  await orcaPage.keyboard.press('Enter')
  await expect(orcaPage.getByText('answer:hello')).toBeVisible({ timeout: 30_000 })
  const userData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const inventory = path.join(userData, 'agent-session-tabs.json')
  const listedChats = (): number =>
    existsSync(inventory) ? (JSON.parse(readFileSync(inventory, 'utf8')) as unknown[]).length : 0
  await expect.poll(listedChats, { timeout: 10_000 }).toBe(1)

  await composer.click()
  await orcaPage.keyboard.type('/exit')
  await orcaPage.screenshot({ path: testInfo.outputPath('05-exit-typed.png') })
  await orcaPage.keyboard.press('Enter')
  await expect
    .poll(async () => (await tabCounts(orcaPage, worktreeId))['agent-session'] ?? 0, {
      timeout: 15_000
    })
    .toBe(0)
  await expect.poll(listedChats, { timeout: 15_000 }).toBe(0)
  await orcaPage.screenshot({ path: testInfo.outputPath('06-chat-ended-by-exit.png') })
})

test("closing a structured chat's tab ends its session on the host and leaves another chat working", async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(120_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentDefaultSurface: 'chat', experimentalNativeChat: true })
  const userData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const inventory = path.join(userData, 'agent-session-tabs.json')
  const listedChats = (): number =>
    existsSync(inventory) ? (JSON.parse(readFileSync(inventory, 'utf8')) as unknown[]).length : 0
  const composer = orcaPage.getByRole('textbox', { name: /^Ask anything/ })
  for (const prompt of ['first', 'second']) {
    await orcaPage.getByRole('button', { name: 'New tab' }).first().click({ force: true })
    await orcaPage
      .getByRole('menuitem', { name: /^Claude(?:\s|$)/i })
      .first()
      .click({ force: true })
    await expect(composer).toBeVisible({ timeout: 30_000 })
    await composer.click()
    await orcaPage.keyboard.type(prompt)
    await orcaPage.keyboard.press('Enter')
    await expect(orcaPage.getByText(`answer:${prompt}`)).toBeVisible({ timeout: 30_000 })
  }
  await expect.poll(listedChats, { timeout: 10_000 }).toBe(2)

  await orcaPage.getByText('Claude Chat', { exact: true }).last().click({ button: 'right' })
  await orcaPage
    .getByRole('menuitem', { name: /^Close(\s|$)/ })
    .first()
    .click()
  await expect
    .poll(async () => (await tabCounts(orcaPage, worktreeId))['agent-session'] ?? 0)
    .toBe(1)
  await expect.poll(listedChats, { timeout: 15_000 }).toBe(1)

  await orcaPage.getByText('Claude Chat', { exact: true }).first().click()
  await expect(composer).toBeVisible({ timeout: 30_000 })
  await composer.click()
  await orcaPage.keyboard.type('still here')
  await orcaPage.keyboard.press('Enter')
  await expect(orcaPage.getByText('answer:still here')).toBeVisible({ timeout: 30_000 })
  await orcaPage.screenshot({ path: testInfo.outputPath('07-other-chat-after-close.png') })
})
