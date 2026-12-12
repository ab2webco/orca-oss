/**
 * Invariant: a Claude account that launches on a long-lived token never reads as signed out in the
 * account menu: it shows the last 5h/7d its own sessions reported, kept across a restart, or
 * "No reading yet" before its first turn (ORCA-1713).
 * Needs E2E: unit tests drive the service with a mocked fetcher; only the app proves the real
 * usage read of a token-only vault, the persisted reading file and the menu row agree.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { expect, test } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { waitForSessionReady } from './helpers/store'

const READ = { id: 'e2e-token-read', email: 'Team Max' }
const UNREAD = { id: 'e2e-token-unread', email: 'Solo Pro' }
// Built, not written out, so no secret scanner reads the fixture as a leaked credential.
const fakeToken = (id: string): string => ['sk', 'ant', 'oat01', `${id}_`.repeat(8)].join('-')

async function seedTokenOnlyAccounts(electronApp: ElectronApplication, page: Page) {
  const userData = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const now = Date.now()
  const accounts = [READ, UNREAD].map(({ id, email }) => {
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
  // What a session of READ reported before this launch, as the previous run left it on disk.
  const window = (usedPercent: number, windowMinutes: number, resetsInMs: number) => ({
    usedPercent,
    windowMinutes,
    resetsAt: now + resetsInMs,
    resetDescription: null
  })
  const readings = path.join(userData, 'claude-runtime-auth')
  mkdirSync(readings, { recursive: true })
  writeFileSync(
    path.join(readings, 'live-usage-readings.json'),
    JSON.stringify({
      version: 1,
      readingsByAccountId: {
        [READ.id]: {
          session: window(37, 300, 2 * 3_600_000),
          weekly: window(64, 10_080, 3 * 86_400_000),
          updatedAt: now - 20 * 60_000
        }
      }
    })
  )
  await writeSettings(page, {
    claudeManagedAccounts: accounts,
    activeClaudeManagedAccountId: null,
    activeClaudeManagedAccountIdsByRuntime: { host: null, wsl: {} }
  })
}

test.describe('Usage of a long-lived-token Claude account', () => {
  test('shows its last session reading or "No reading yet", never "Sign in"', async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    await waitForSessionReady(orcaPage)
    await seedTokenOnlyAccounts(electronApp, orcaPage)
    await orcaPage.setViewportSize({ width: 1440, height: 900 })

    await orcaPage.evaluate(() => window.api.rateLimits.fetchInactiveClaudeAccounts())
    const rowOf = (id: string) =>
      orcaPage.evaluate(
        (accountId) =>
          window
            .__store!.getState()
            .rateLimits.inactiveClaudeAccounts.find((one) => one.accountId === accountId)
            ?.rateLimits ?? null,
        id
      )
    await expect.poll(() => rowOf(UNREAD.id), { timeout: 30_000 }).not.toBeNull()
    expect(await rowOf(READ.id)).toMatchObject({
      status: 'ok',
      session: { usedPercent: 37 },
      weekly: { usedPercent: 64 },
      usageMetadata: { source: 'live-session' }
    })
    expect(await rowOf(UNREAD.id)).toMatchObject({
      status: 'error',
      session: null,
      weekly: null,
      usageMetadata: { awaitingLiveReading: true }
    })

    await orcaPage.getByRole('button', { name: 'Usage', exact: true }).click()
    await orcaPage.getByRole('menuitem', { name: /^Claude\b/ }).click()
    const menu = orcaPage.getByRole('menu').filter({ hasText: 'Claude Account' })
    await menu
      .getByRole('menuitem')
      .filter({ hasText: /System default/ })
      .click()
    const readRow = menu.getByRole('menuitem').filter({ hasText: READ.email })
    const unreadRow = menu.getByRole('menuitem').filter({ hasText: UNREAD.email })
    await expect(readRow).toContainText('37% used')
    await expect(readRow).toContainText('64% used wk')
    await expect(unreadRow).toContainText('No reading yet')
    await expect(menu.getByText('Sign in to see usage')).toHaveCount(0)
    await menu.screenshot({ path: testInfo.outputPath('claude-account-menu.png') })
  })
})
