/**
 * Invariant: on a host whose Claude accounts are all token-only, Settings → Accounts makes one the
 * default, and a plain Claude tab then runs on that account's vault (CLAUDE_CONFIG_DIR) with the
 * vault as its terminal owner, while the shared ~/.claude is never written (ORCA-1599).
 * Needs E2E: unit tests call the services directly; only the app proves the row click reaches
 * main, the PTY spawn takes the vault env and the live-PTY gate records the owner.
 */

import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { expect, test } from './helpers/orca-app'
import { readElectronResolvedHome } from './helpers/electron-home-isolation'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForTerminalOutput } from './helpers/terminal'

const ACCOUNTS = [
  { id: 'e2e-token-team', email: 'Team Max' },
  { id: 'e2e-token-solo', email: 'Solo Pro' }
] as const
const CAPTURE = process.env.ORCA_E2E_CAPTURE === '1'
// Built, not written out, so no secret scanner reads the fixture as a leaked credential.
const fakeToken = (id: string): string => ['sk', 'ant', 'oat01', `${id}_`.repeat(8)].join('-')

/** A `claude` that prints the config dir it was launched on and stays live, so it has an owner. */
function claudeShimEnv(): Record<string, string> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-claude-vault-default-'))
  const shim = path.join(dir, 'claude')
  writeFileSync(
    shim,
    '#!/bin/sh\necho "LAUNCHED_ON=${CLAUDE_CONFIG_DIR:-shared}"\nexec sleep 300\n'
  )
  chmodSync(shim, 0o755)
  return { PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}` }
}

test.use({ orcaAppExtraEnv: claudeShimEnv() })

async function seedTokenOnlyAccounts(electronApp: ElectronApplication, page: Page) {
  const userData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const now = Date.now()
  const accounts = ACCOUNTS.map(({ id, email }) => {
    const vault = path.join(userData, 'claude-accounts', id, 'auth')
    mkdirSync(vault, { recursive: true })
    writeFileSync(path.join(vault, '.orca-managed-claude-auth'), `${id}\n`)
    writeFileSync(
      path.join(vault, 'settings.json'),
      `${JSON.stringify({ env: { CLAUDE_CODE_OAUTH_TOKEN: fakeToken(id) } })}\n`
    )
    return {
      id,
      email,
      managedAuthPath: vault,
      managedAuthRuntime: 'host' as const,
      authMethod: 'subscription-oauth' as const,
      tokenOnly: true,
      longLivedTokenSetAt: now,
      createdAt: now,
      updatedAt: now,
      lastAuthenticatedAt: now
    }
  })
  await writeSettings(page, {
    claudeManagedAccounts: accounts,
    activeClaudeManagedAccountId: null,
    activeClaudeManagedAccountIdsByRuntime: { host: null, wsl: {} }
  })
  return accounts
}

/** Every file under the shared ~/.claude with its contents, so any write shows up. */
function readSharedClaudeHome(root: string): Record<string, string> {
  const files: Record<string, string> = {}
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile()) {
        files[path.relative(root, full)] = readFileSync(full, 'utf8')
      }
    }
  }
  mkdirSync(root, { recursive: true })
  walk(root)
  return files
}

function accountRow(page: Page, name: string): Locator {
  return page.locator('div.rounded-md.border').filter({ hasText: name }).last()
}

async function capture(page: Page, testInfo: TestInfo, name: string, subject: Locator) {
  if (!CAPTURE) {
    return
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await subject.scrollIntoViewIfNeeded()
    for (const theme of ['dark', 'light'] as const) {
      await writeSettings(page, { theme })
      await page.waitForTimeout(300)
      await subject.screenshot({ path: testInfo.outputPath(`${name}-${width}-${theme}.png`) })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

test.describe('A token-only account as the host default Claude account', () => {
  test.skip(process.platform === 'win32', 'the stand-in claude is a POSIX script')

  test('is accepted, and a plain Claude tab runs on its vault without writing ~/.claude', async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    const [team] = await seedTokenOnlyAccounts(electronApp, orcaPage)
    const sharedHome = path.join(await readElectronResolvedHome(electronApp), '.claude')
    const sharedBefore = readSharedClaudeHome(sharedHome)

    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.openSettingsTarget({ pane: 'accounts', repoId: null })
      state.openSettingsPage()
    })
    const row = accountRow(orcaPage, team!.email)
    await row.getByRole('button').filter({ hasText: team!.email }).first().click()
    await expect(row.locator('[data-slot="badge"]', { hasText: /^Active$/ })).toBeVisible({
      timeout: 30_000
    })
    await expect
      .poll(() =>
        orcaPage.evaluate(
          () => window.__store!.getState().settings?.activeClaudeManagedAccountIdsByRuntime?.host
        )
      )
      .toBe(team!.id)
    await capture(orcaPage, testInfo, 'token-only-default-accounts', row.locator('..'))

    // A plain Claude tab: no worktree pin and no explicit account, as New tab → Claude starts it.
    await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
    await ensureTerminalVisible(orcaPage)
    const tabId = await orcaPage.evaluate((id) => {
      const store = window.__store!
      const tab = store.getState().createTab(id, undefined, undefined, { launchAgent: 'claude' })
      store.getState().queueTabStartupCommand(tab.id, { command: 'claude', launchAgent: 'claude' })
      store.getState().setActiveTab(tab.id)
      return tab.id
    }, worktreeId)
    await waitForTerminalOutput(orcaPage, `LAUNCHED_ON=${team!.managedAuthPath}`, 30_000)

    const ptyId = await orcaPage.evaluate(
      (tab) => window.__store!.getState().ptyIdsByTabId[tab]?.[0] ?? null,
      tabId
    )
    expect(ptyId).toBeTruthy()
    const owner = await orcaPage.evaluate(
      (id) => window.api.claudeAccounts.getLivePtyAccount({ ptyId: id }),
      ptyId!
    )
    expect(owner).toEqual({ accountId: team!.id, injected: true })
    expect(readSharedClaudeHome(sharedHome)).toEqual(sharedBefore)
  })
})
