import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { openLeadHome, openTeamInbox } from './helpers/agent-home'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { GameInboxThreadsRead } from '../../src/shared/orchestrator-game-team-thread'

// Why a handle no address of the lead's names: what a reminted, rotated or closed lead pane signs with.
const OLD_LEAD_PANE = 'term_32692a4a-acc6-4f6c-92bb-72d7dd99713b'
const WORDS = 'Pause the arcade until the release ships'
const THREAD = { en: 'Thread', es: 'Hilo' } as const
const QUOTE = { en: `You wrote: “${WORDS}”`, es: `Escribiste: «${WORDS}»` } as const

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

// A lead's replies in Bandeja > Hilo read as the lead, quoting the person's words (ORCA-1742).
test("a lead's reply to the person's Team thread post shows the lead and a quote, never a term_ handle", async ({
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
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  // Why a foreground process: a lead pane back at its shell is not a live lead.
  await client.call('terminal.send', {
    terminal: lead,
    text: 'node -e "setInterval(() => {}, 1e9)"',
    enter: true
  })
  await expect
    .poll(async () => {
      const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
        terminalHandle: lead,
        project: 'e2e',
        label: 'Alfred'
      })
      return registered.result.registered
    })
    .toBe(true)
  await emitCodexHookStatus(await readHookEndpoint(electronApp), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })

  await client.call('game.ownerPost', { worktreeId, text: WORDS })
  let postId: string | undefined
  await expect
    .poll(async () => {
      const read = await client.call<GameInboxThreadsRead>('game.inboxThreads', {
        worktreeId,
        team: true
      })
      postId = read.result.team?.posts.find((post) => post.author.kind === 'owner')?.id
      return postId
    })
    .toBeTruthy()
  // The lead answers as `orca orchestration reply` does, then once more from a pane it left.
  await client.call('orchestration.reply', {
    id: postId,
    body: 'Paused: nobody starts it.',
    from: lead
  })
  await client.call('orchestration.send', {
    from: OLD_LEAD_PANE,
    to: 'owner',
    type: 'status',
    subject: `Re: Owner in the Team thread: ${WORDS}`,
    body: 'Done: the arcade is paused until the release.'
  })

  await openLeadHome(orcaPage)
  const thread = (await openTeamInbox(orcaPage, 'messages')).getByTestId('game-team-thread')
  const moved = thread
    .locator('[data-team-post-kind="note"]')
    .filter({ hasText: 'Done: the arcade is paused' })
  await expect(thread.getByText('Done: the arcade is paused until the release.')).toBeVisible({
    timeout: 30_000
  })
  await expect(thread.getByText('Paused: nobody starts it.')).toBeVisible()

  for (const language of ['en', 'es'] as const) {
    await writeSettings(orcaPage, { uiLanguage: language })
    await expect(orcaPage.locator('[data-team-inbox-tab="messages"]')).toContainText(
      THREAD[language]
    )
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await expect(thread).not.toContainText('term_')
      await expect(thread).not.toContainText('Owner in the Team thread')
      await expect(thread.locator('[data-team-post-quote]')).toHaveCount(2)
      await expect(thread.locator('[data-team-post-quote]').first()).toHaveText(QUOTE[language])
      // Why the canvas: the lead's sprite face, where the bug drew the generic people icon.
      await expect(moved.locator('canvas[data-team-face]')).toHaveCount(1)
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`hilo-${language}-${theme}.png`)
      })
    }
  }
})
