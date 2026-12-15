import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { openLeadHome, openTeamInbox } from './helpers/agent-home'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'
import type { GameInboxThreadsRead } from '../../src/shared/orchestrator-game-team-thread'

const FIRST = 'Pause the arcade until the release ships'
const SECOND = 'Then start ORCA-12 first thing tomorrow'
const THREAD = { en: 'Thread', es: 'Hilo' } as const
const QUOTE = {
  en: (words: string) => `You wrote: “${words}”`,
  es: (words: string) => `Escribiste: «${words}»`
} as const
const FOREVER = 'node -e "setInterval(() => {}, 1e9)"'

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

// A lead's replies in Bandeja > Hilo read as the lead, under the person's words or quoting them (ORCA-1742, ORCA-1754).
test("a lead's reply from a pane that is no longer the lead shows the lead and a quote, never a term_ handle", async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const endpoint = await readHookEndpoint(electronApp)
  await writeSettings(orcaPage, { uiLanguage: 'en' })

  const becomeLead = async (handle: string, paneKey: string): Promise<void> => {
    await expect
      .poll(async () => {
        const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
          terminalHandle: handle,
          project: 'e2e',
          label: 'Alfred'
        })
        return registered.result.registered
      })
      .toBe(true)
    await emitCodexHookStatus(endpoint, {
      paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })
  }
  const ownerPost = async (text: string): Promise<string> => {
    // Why a poll: the lead just registered, and the board reads it live only once its status lands.
    await expect
      .poll(async () =>
        client
          .call('game.ownerPost', { worktreeId, text })
          .then(() => true)
          .catch(() => false)
      )
      .toBe(true)
    let id: string | undefined
    await expect
      .poll(async () => {
        const read = await client.call<GameInboxThreadsRead>('game.inboxThreads', {
          worktreeId,
          team: true
        })
        id = read.result.team?.posts.find(
          (post) => post.author.kind === 'owner' && post.body === text
        )?.id
        return id
      })
      .toBeTruthy()
    return id!
  }

  // Lead A answers the person with `orchestration reply`, as its brief says.
  const leadA = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  // Why a foreground process: a lead pane back at its shell is not a live lead.
  await client.call('terminal.send', { terminal: leadA, text: FOREVER, enter: true })
  await becomeLead(leadA, pane.paneKey)
  await client.call('orchestration.reply', {
    id: await ownerPost(FIRST),
    body: 'Paused: nobody starts it.',
    from: leadA
  })

  // Why: A's pane closes and B leads; A's reply now comes from a handle no lead address names.
  const leadB = (
    await client.call<{ terminal: { handle: string } }>('terminal.create', {
      worktree: `id:${worktreeId}`,
      command: FOREVER
    })
  ).result.terminal.handle
  const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
  const b = listed.result.terminals.find((one) => one.handle === leadB)!
  await client.call('terminal.close', { terminal: leadA })
  await becomeLead(leadB, `${b.tabId}:${b.leafId}`)
  await client.call('orchestration.reply', {
    id: await ownerPost(SECOND),
    body: 'Queued for tomorrow.',
    from: leadB
  })

  await openLeadHome(orcaPage)
  const thread = (await openTeamInbox(orcaPage, 'messages')).getByTestId('game-team-thread')
  const fromA = thread.locator('article').filter({ hasText: 'Paused: nobody starts it.' })
  await expect(fromA).toBeVisible({ timeout: 30_000 })
  await expect(thread.getByText('Queued for tomorrow.')).toBeVisible()

  for (const language of ['en', 'es'] as const) {
    await writeSettings(orcaPage, { uiLanguage: language })
    await expect(orcaPage.locator('[data-team-inbox-tab="messages"]')).toContainText(
      THREAD[language]
    )
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await expect(thread).not.toContainText('term_')
      await expect(thread).not.toContainText('Owner in the Team thread')
      // ORCA-1754: a reply under the person's post quotes nothing; A's quotes words the thread no longer shows.
      const quotes = thread.locator('[data-team-post-quote]')
      await expect(quotes).toHaveText([QUOTE[language](FIRST)])
      await expect(thread.locator('article[data-team-post-reply]')).toHaveCount(1)
      await expect(thread.getByText(SECOND)).toBeVisible()
      // Why the canvas: the lead's sprite face, where the bug drew the generic people icon.
      await expect(fromA.locator('canvas[data-team-face]')).toHaveCount(1)
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`hilo-${language}-${theme}.png`)
      })
    }
  }
})
